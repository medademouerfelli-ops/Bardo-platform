'use strict';
// Reads a public aiesec.org opportunity page (https://aiesec.org/opportunity/global-teacher/1332209) and turns it into Bardo opportunity fields.
// Best effort: it looks for structured data first (JSON-LD, the page's embedded Next.js data, meta tags), then falls back to the visible text.
// If aiesec.org refuses the server (bot protection) or the page needs a login, the caller gets { ok:false } and can paste the page text instead.
const match = require('./match');
const { HttpError, clean, cleanLong } = require('./core');

const PRODUCT_OF = { 'global-volunteer': 'GV', 'global-volunteering': 'GV', 'global-teacher': 'GTe', 'global-teaching': 'GTe', 'global-talent': 'GTa', 'global-talents': 'GTa' };
const MAX_BYTES = 2.5e6, DAY = 864e5;

function parseUrl(raw) {
  let u; try { u = new URL(String(raw || '').trim()); } catch { throw new HttpError(422, 'That does not look like a web address. Paste the full link from aiesec.org.'); }
  if (u.protocol !== 'https:' || !/(^|\.)aiesec\.org$/i.test(u.hostname)) throw new HttpError(422, 'Only https://aiesec.org opportunity links can be read.');
  const m = u.pathname.match(/\/opportunity\/([a-z-]+)\/(\d+)/i);
  if (!m) throw new HttpError(422, 'This is not an opportunity page. It should look like https://aiesec.org/opportunity/global-teacher/1332209');
  u.hash = ''; u.search = '';
  return { url: u.href, slug: m[1].toLowerCase(), id: m[2], product: PRODUCT_OF[m[1].toLowerCase()] || null };
}

async function fetchHtml(url) {
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    const h = new URL(cur); if (h.protocol !== 'https:' || !/(^|\.)aiesec\.org$/i.test(h.hostname)) throw new Error('The page redirected away from aiesec.org.');
    const res = await fetch(cur, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AIESEC-Bardo/1.0)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(12000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { cur = new URL(res.headers.get('location'), cur).href; continue; }
    if (!res.ok) throw new Error(`aiesec.org answered ${res.status}${res.status === 403 || res.status === 429 ? ' (it blocks automatic reading)' : ''}.`);
    const buf = Buffer.from(await res.arrayBuffer()); if (buf.length > MAX_BYTES) throw new Error('The page is too large to read.');
    return buf.toString('utf8');
  }
  throw new Error('Too many redirects.');
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
const decode = s => String(s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e.toLowerCase()] ?? m));
function toText(html) {
  return decode(html.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|div|li|h[1-6]|tr|section|ul|ol)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const metaOf = (html, name) => { const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i')) || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${name}["']`, 'i')); return m ? decode(m[1]).trim() : ''; };
function jsonBlocks(html) {
  const out = []; for (const m of html.matchAll(/<script[^>]+(?:type=["']application\/ld\+json["']|id=["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script>/gi)) { try { out.push(JSON.parse(m[1])); } catch { /* ignore a broken block */ } } return out;
}
function* walk(o, depth = 0) { if (depth > 12 || o === null || typeof o !== 'object') return; yield o; for (const v of Array.isArray(o) ? o : Object.values(o)) yield* walk(v, depth + 1); }
const str = v => typeof v === 'string' ? v : (v && typeof v === 'object' ? (v.name || v.option || v.title || v.label || '') : '');
const list = v => (Array.isArray(v) ? v : []).map(str).filter(Boolean);
const day = v => { const t = Date.parse(v); return isNaN(t) ? null : new Date(t).toISOString().slice(0, 10); };

function fromStructured(blocks) {
  const f = {};
  for (const b of blocks) for (const o of walk(b)) {
    const type = [].concat(o['@type'] || []).join(',');
    if (/JobPosting/i.test(type)) { f.title = f.title || str(o.title); f.description = f.description || toText(String(o.description || '')); f.deadline = f.deadline || day(o.validThrough); f.country = f.country || str(o.jobLocation && (o.jobLocation.address || o.jobLocation)?.addressCountry) || str(o.jobLocation?.address?.addressCountry); f.city = f.city || str(o.jobLocation?.address?.addressLocality); }
    if (typeof o.title === 'string' && (typeof o.description === 'string' || o.role_info || o.skills || o.backgrounds)) {   // the API-shaped object the site embeds
      f.title = f.title || o.title; if (typeof o.description === 'string') f.description = f.description || toText(o.description);
      f.deadline = f.deadline || day(o.applications_close_date || o.application_deadline); f.start_date = f.start_date || day(o.earliest_start_date || o.start_date);
      f.skills = f.skills || list(o.skills).concat(list(o.languages)).join(', '); f.backgrounds = f.backgrounds || list(o.backgrounds); f.languages = f.languages || list(o.languages);
      f.country = f.country || str(o.country) || str(o.host_lc && o.host_lc.country) || str(o.location && o.location.country);
      f.city = f.city || str(o.city) || str(o.role_info && o.role_info.city); f.company = f.company || str(o.organisation) || str(o.organization) || str(o.company);
      if (o.duration_months || o.duration) f.duration_months = Number(o.duration_months || o.duration) || f.duration_months;
    }
  }
  return f;
}

// Pick out what the page says it needs, so the skills list is built from the requirements and not from marketing text.
function requirementsOf(text) {
  const m = text.match(/(?:^|\n)\s*(?:requirements?|skills? (?:needed|required)|qualifications?|who (?:we|are we) (?:are )?looking for|profile|what we expect from you|candidate profile)\s*:?\s*\n?([\s\S]{20,1200}?)(?:\n\s*\n|\n\s*(?:benefits?|what you(?:'|’)ll|responsibilit|about|how to apply|faq)|$)/i);
  return m ? m[1].trim() : '';
}
function fromText(text) {
  const f = {}, grab = re => { const m = text.match(re); return m ? m[1].trim() : ''; };
  f.country = grab(/(?:^|\n)\s*(?:country|location|host country)\s*[:\-–]\s*([A-Za-zÀ-ÿ' .]+?)(?:\s*[,(\n]|$)/i);
  const dur = text.match(/duration[^\n]{0,30}?(\d+(?:\.\d+)?)\s*(?:-\s*\d+(?:\.\d+)?\s*)?(months?|weeks?)/i); if (dur) f.duration_months = Math.round((dur[2].toLowerCase().startsWith('w') ? Number(dur[1]) / 4.33 : Number(dur[1])) * 10) / 10;
  f.deadline = day(grab(/(?:deadline|apply before|applications? close[sd]?)[^\n\d]{0,30}(\d{4}-\d{2}-\d{2})/i));
  f.start_date = day(grab(/(?:start(?:ing)? date|earliest start)[^\n\d]{0,20}(\d{4}-\d{2}-\d{2})/i));
  return f;
}
function guessCountry(text) {
  let best = null;
  for (const c of match.COUNTRIES) { const i = text.search(new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')); if (i >= 0 && (!best || i < best.i)) best = { c, i }; }
  return best ? best.c : '';
}

// Turn page HTML (or pasted page text) into the fields of a Bardo opportunity. `assumed` lists what had to be guessed so the screen can say so.
function analyze({ html, text, url, product }) {
  const f = html ? fromStructured(jsonBlocks(html)) : {}, plain = text || (html ? toText(html) : ''), t = fromText(plain), warnings = [], assumed = [];
  const og = html ? (metaOf(html, 'og:title') || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') : '';
  const title = clean(f.title || decode(og).replace(/\s*[|\-–]\s*AIESEC.*$/i, '').trim() || (plain.split('\n').find(l => l.trim().length > 3) || ''), 120);
  const desc = cleanLong(f.description || (html && metaOf(html, 'og:description')) || '', 3000), body = cleanLong(plain, 6000);
  const reqs = requirementsOf(plain), description = cleanLong([desc && !body.includes(desc.slice(0, 80)) ? desc : '', reqs && !desc.includes(reqs.slice(0, 60)) ? 'Requirements: ' + reqs : '', desc ? '' : body].filter(Boolean).join('\n\n') || body, 3000);
  const prod = product || (/global teacher/i.test(plain) ? 'GTe' : /global volunteer/i.test(plain) ? 'GV' : /global talent/i.test(plain) ? 'GTa' : '');
  let country = clean(f.country || t.country, 60); if (!country) { country = guessCountry(title + '\n' + plain.slice(0, 2500)); if (country) warnings.push(`The country was not labelled on the page. Bardo guessed ${country}: please check it.`); }
  if (country && !match.COUNTRIES.some(c => c.toLowerCase() === country.toLowerCase())) warnings.push(`“${country}” is not a country Bardo knows (it may be a city). Please check the country.`);
  const found = [...new Set([...Object.keys(match.extractSkills(title + '\n' + (reqs || description))), ...(f.skills ? f.skills.split(',').map(s => s.trim()).filter(Boolean) : [])])];
  const details = match.extractDetails(`${title}\n${plain}`, { backgrounds: f.backgrounds, languages: f.languages });
  for (const k of [...details.skills_required, ...details.skills_preferred]) if (!found.some(x => x.toLowerCase() === k.toLowerCase())) found.push(k);
  let duration = f.duration_months || t.duration_months || null; if (!duration) { duration = prod === 'GV' ? 1.5 : 3; assumed.push(`duration (${duration} months)`); }
  let start = f.start_date || t.start_date || null; if (!start) { start = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10); assumed.push('start date (in 30 days)'); }
  return { ok: true, fields: { title, product: prod, country, city: clean(f.city, 60), duration_months: duration, start_date: start, deadline: f.deadline || t.deadline || '', skills: clean(found.join(', '), 300), description, slots: 1, link: url || '', details }, assumed, warnings,
    missing: [!title && 'title', !prod && 'product', !country && 'country'].filter(Boolean), chars: plain.length };
}

async function preview(b) {
  const p = parseUrl(b.url);
  if (b.text && String(b.text).trim().length >= 40) return { ...analyze({ text: String(b.text).slice(0, 60000), url: p.url, product: p.product }), source: 'pasted text', url: p.url };
  let html; try { html = await fetchHtml(p.url); } catch (e) { return { ok: false, reason: /fetch failed|ENOTFOUND|ECONN|timeout|abort|terminated/i.test(e.message || '') ? 'Bardo could not connect to aiesec.org from its server.' : (e.message || 'Could not reach aiesec.org.'), needText: true, url: p.url, product: p.product }; }
  const r = analyze({ html, url: p.url, product: p.product });
  if (r.chars < 200 || (!r.fields.title && !r.fields.description)) return { ok: false, reason: 'The page came back with almost no readable content. It probably needs JavaScript or a login.', needText: true, url: p.url, product: p.product };
  return { ...r, source: 'the page', url: p.url };
}
module.exports = { parseUrl, analyze, preview, toText };
