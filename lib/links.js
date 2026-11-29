'use strict';
// Useful links the LC uses every day (forms, drives, training, partners). Only web addresses are accepted.
const db = require('./db');
const { HttpError, clean, cleanLong, now } = require('./core');
const CATEGORIES = { forms: 'Forms', docs: 'Docs and drives', training: 'Training', opportunities: 'Opportunities', partners: 'Partners', social: 'Social media', tools: 'Tools', other: 'Other' };

function fields(b, prev = {}) {
  const title = clean(b.title ?? prev.title, 100); if (title.length < 2) throw new HttpError(422, 'Give the link a name.');
  let url = clean(b.url ?? prev.url, 600); if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
  let u; try { u = new URL(url); } catch { throw new HttpError(422, 'That web address does not look right.'); }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) throw new HttpError(422, 'Use a web address that starts with http:// or https://.');
  return { title, url: u.href, category: CATEGORIES[b.category] ? b.category : (prev.category || 'other'), notes: cleanLong(b.notes ?? prev.notes ?? '', 500), pinned: b.pinned === undefined ? (prev.pinned || 0) : (b.pinned ? 1 : 0) };
}
const list = () => db.all('SELECT * FROM links ORDER BY pinned DESC, category, LOWER(title)');
async function add(b) { const f = fields(b), t = now(); return { id: await db.insert('INSERT INTO links(title,url,category,notes,pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', [f.title, f.url, f.category, f.notes, f.pinned, t, t]) }; }
async function update(id, b) { const l = await db.get('SELECT * FROM links WHERE id=?', [id]); if (!l) throw new HttpError(404, 'Link not found.'); const f = fields(b, l); await db.run('UPDATE links SET title=?,url=?,category=?,notes=?,pinned=?,updated_at=? WHERE id=?', [f.title, f.url, f.category, f.notes, f.pinned, now(), id]); }
const remove = id => db.run('DELETE FROM links WHERE id=?', [id]);
module.exports = { CATEGORIES, list, add, update, remove };
