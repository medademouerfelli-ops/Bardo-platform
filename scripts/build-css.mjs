// Builds public/styles.css from the classes used in public/*.html and public/*.js.
// Run after changing any class names:   node scripts/build-css.mjs
// Needs the tailwindcss package (v4):    npm i -D tailwindcss
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), pub = path.join(root, 'public');
const req = createRequire(import.meta.url);
let pkgDir; for (const base of [root, '/opt/npm-tools']) { try { pkgDir = path.dirname(req.resolve('tailwindcss/package.json', { paths: [base] })); break; } catch {} }
if (!pkgDir) { console.error('tailwindcss not found. Run: npm i -D tailwindcss'); process.exit(1); }
const { compile } = await import(pathToFileURL(path.join(pkgDir, 'dist', 'lib.mjs')).href);

const theme = `
@import "tailwindcss";
@theme {
  --color-on-surface:#0f1d29; --color-outline:#717785; --color-outline-variant:#c1c6d6; --color-surface:#f7f9ff;
  --color-surface-container-lowest:#ffffff; --color-surface-container-low:#edf4ff; --color-surface-container:#e2efff; --color-surface-container-high:#dbeafb;
  --color-primary:#005bb2; --color-primary-container:#0073df; --color-primary-fixed:#d6e3ff; --color-on-primary-fixed:#001b3d; --color-on-primary-fixed-variant:#00468c;
  --color-secondary:#49607e; --color-secondary-container:#c4dcff; --color-on-secondary-container:#49617f;
  --color-tertiary:#b02612; --color-tertiary-container:#d34029; --color-tertiary-fixed:#ffdad4; --color-on-tertiary-fixed:#3f0300; --color-on-tertiary-fixed-variant:#900e00;
  --color-on-surface-variant:#414754; --color-error:#ba1a1a;
  --font-sans:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif; --font-display:"Plus Jakarta Sans",Inter,ui-sans-serif,system-ui,sans-serif;
  --radius-sm:0.125rem; --shadow-sm:0 1px 2px 0 rgb(0 0 0 / 0.05);
}
@layer base { *,::before,::after{ border-color:#e5e7eb } button{cursor:pointer} }
`;
const files = fs.readdirSync(pub).filter(f => /\.(html|js)$/.test(f) && f !== 'theme.js').map(f => fs.readFileSync(path.join(pub, f), 'utf8'));
const cand = new Set(); for (const t of files) for (const m of t.matchAll(/[^\s"'`<>=(){};,]+/g)) cand.add(m[0]);
const load = async (id, base) => {
  const p = id === 'tailwindcss' ? path.join(pkgDir, 'index.css') : id.startsWith('tailwindcss/') ? path.join(pkgDir, id.slice(12) + '.css') : path.resolve(base, id);
  return { path: p, base: path.dirname(p), content: fs.readFileSync(p, 'utf8') };
};
const c = await compile(theme, { base: root, loadStylesheet: load, loadModule: async () => { throw new Error('plugins not supported'); } });
let css = c.build([...cand]);
try { const es = await import(pathToFileURL(req.resolve('esbuild', { paths: [root, '/opt/npm-tools'] })).href); css = (await es.transform(css, { loader: 'css', minify: true })).code; } catch { /* esbuild optional: output stays readable */ }
fs.writeFileSync(path.join(pub, 'styles.css'), css);
console.log('public/styles.css', (css.length / 1024).toFixed(1) + ' KB from', cand.size, 'tokens');
