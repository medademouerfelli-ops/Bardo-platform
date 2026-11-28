'use strict';
// Local development server: serves public/ and the same API handler Vercel runs.  node server.js
const http = require('http'), fs = require('fs'), path = require('path');
const handler = require('./api/index');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p.startsWith('/api/') || p === '/verify') return handler(req, res);
  const file = p === '/' ? '/index.html' : p === '/apply' ? '/register.html' : p;
  const fp = path.join(PUB, path.normalize(file));
  if (!fp.startsWith(PUB) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', MIME[path.extname(fp)] || 'application/octet-stream'); fs.createReadStream(fp).pipe(res);
});
if (require.main === module) server.listen(PORT, () => console.log(`Bardo running at http://localhost:${PORT}\n  Attraction form: /apply\n  Dashboard:       /   (admin key: ${process.env.ADMIN_KEY || 'aiesec'})`));
module.exports = server;
