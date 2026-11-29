'use strict';
// Calendar: events stored in Bardo, optionally mirrored two ways with one Google Calendar (lib/gcal.js).
//
// Sync rules (kept simple on purpose):
//   1. Push first: every event changed in Bardo is sent to Google (new, edited, deleted).
//   2. Then pull: changes made in Google since the last sync come back (new, edited, deleted).
//   3. If the same event changed in both places, the later change wins.
//   4. Recurring Google events are imported read-only (only the series' first date is shown).
//   5. Events that belong to an LC activity are edited from LC building; a time or title change made in Google is copied back to the activity.
const crypto = require('crypto');
const db = require('./db'), gcal = require('./gcal');
const { HttpError, clean, cleanLong } = require('./core');

const DAY = 864e5, now = () => Date.now();
const KINDS = { event: 'Event', meeting: 'Meeting', deadline: 'Deadline', campaign: 'Campaign', activity: 'LC activity' };

// ---------- settings ----------
const getSetting = async k => ((await db.get('SELECT v FROM settings WHERE k=?', [k])) || {}).v || '';
const setSetting = (k, v) => db.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', [k, String(v)]);

// ---------- events ----------
const toMs = v => typeof v === 'number' ? v : (typeof v === 'string' && /^\d{10,14}$/.test(v) ? Number(v) : typeof v === 'string' && v ? Date.parse(v) : NaN);
function parseEvent(b, prev) {
  const title = clean(b.title ?? (prev && prev.title), 120);
  if (title.length < 2) throw new HttpError(422, 'Give the event a title of at least 2 characters.');
  const all = b.all_day !== undefined ? (b.all_day ? 1 : 0) : (prev ? prev.all_day : 0);
  let s = toMs(b.starts_at ?? (prev && prev.starts_at)), e = toMs(b.ends_at ?? (prev && prev.ends_at));
  if (isNaN(s)) throw new HttpError(422, 'Choose a start date and time.');
  if (all) { s = Math.floor(s / DAY) * DAY; e = isNaN(e) || e <= s ? s + DAY : Math.max(Math.floor(e / DAY) * DAY, s + DAY); }
  else { if (isNaN(e)) e = s + 36e5; if (e < s) throw new HttpError(422, 'The event cannot end before it starts.'); }
  const kind = KINDS[b.kind] ? b.kind : (prev ? prev.kind : 'event');
  return { title, description: cleanLong(b.description ?? (prev && prev.description) ?? '', 4000), location: clean(b.location ?? (prev && prev.location) ?? '', 300), kind, starts_at: s, ends_at: e, all_day: all };
}

async function createEvent(b, opts = {}) {
  const f = parseEvent(b), t = now();
  const id = await db.insert('INSERT INTO calendar_events(title,description,location,kind,starts_at,ends_at,all_day,source,readonly,dirty,deleted,ref_type,ref_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,1,0,?,?,?,?)',
    [f.title, f.description, f.location, opts.kind || f.kind, f.starts_at, f.ends_at, f.all_day, 'bardo', opts.ref_type || null, opts.ref_id || null, t, t]);
  const sync = await trySync();
  return { id, sync };
}
async function getEvent(id) { const e = await db.get('SELECT * FROM calendar_events WHERE id=? AND deleted=0', [id]); if (!e) throw new HttpError(404, 'Event not found.'); return e; }
async function updateEvent(id, b, opts = {}) {
  const e = await getEvent(id);
  if (e.readonly) throw new HttpError(409, 'This is a recurring Google event. Edit it in Google Calendar.');
  if (e.ref_type === 'activity' && !opts.internal) throw new HttpError(409, 'This event belongs to an LC activity. Change it in LC building.');
  const f = parseEvent(b, e);
  await db.run('UPDATE calendar_events SET title=?,description=?,location=?,kind=?,starts_at=?,ends_at=?,all_day=?,dirty=1,updated_at=? WHERE id=?', [f.title, f.description, f.location, e.ref_type ? e.kind : f.kind, f.starts_at, f.ends_at, f.all_day, now(), id]);
  return { sync: await trySync() };
}
async function deleteEvent(id, opts = {}) {
  const e = await getEvent(id);
  if (e.ref_type === 'activity' && !opts.internal) throw new HttpError(409, 'This event belongs to an LC activity. Cancel or delete the activity in LC building.');
  if (e.readonly) throw new HttpError(409, 'This is a recurring Google event. Delete it in Google Calendar.');
  if (e.google_id && gcal.configured()) { await db.run('UPDATE calendar_events SET deleted=1,dirty=1,updated_at=? WHERE id=?', [now(), id]); return { sync: await trySync() }; }
  await db.run('DELETE FROM calendar_events WHERE id=?', [id]); return { sync: null };
}

// Events in a window, plus opportunity deadlines (read-only, taken from the Opportunities list).
async function listEvents(from, to) {
  const f = toMs(from), t = toMs(to);
  if (isNaN(f) || isNaN(t) || t < f || t - f > 400 * DAY) throw new HttpError(400, 'Choose a date range of at most 13 months.');
  const rows = await db.all('SELECT * FROM calendar_events WHERE deleted=0 AND ends_at>=? AND starts_at<=? ORDER BY starts_at', [f, t]);
  const d = ms => new Date(ms).toISOString().slice(0, 10);
  const opps = await db.all("SELECT id,title,product,country,deadline FROM opportunities WHERE status='open' AND deadline IS NOT NULL AND deadline>=? AND deadline<=?", [d(f), d(t)]);
  const virtual = opps.map(o => { const s = Date.parse(o.deadline + 'T00:00:00Z'); return { id: 'opp-' + o.id, title: 'Deadline: ' + o.title, description: `${o.product} · ${o.country}`, location: '', kind: 'deadline', starts_at: s, ends_at: s + DAY, all_day: 1, source: 'bardo', readonly: 1, virtual: 1, ref_type: 'opportunity', ref_id: o.id } });
  return [...rows.map(r => ({ ...r, google_id: undefined, dirty: undefined })), ...virtual].sort((a, b) => a.starts_at - b.starts_at);
}

// ---------- sync ----------
async function status() {
  const configured = gcal.configured();
  const pending = Number((await db.get('SELECT COUNT(*) c FROM calendar_events WHERE dirty=1 AND readonly=0')).c) || 0;
  return { configured, serviceAccount: gcal.serviceAccountEmail(), calendarId: gcal.calendarId() || null, timeZone: gcal.timeZone ? gcal.timeZone() : null,
    lastSync: Number(await getSetting('gcal_last_sync')) || null, lastError: (await getSetting('gcal_last_error')) || null, pending };
}

async function pushOne(ev) {
  if (ev.deleted) {
    if (ev.google_id) { try { await gcal.remove(ev.google_id); } catch (e) { if (![404, 410].includes(e.status)) throw e; } }
    await db.run('DELETE FROM calendar_events WHERE id=?', [ev.id]); return;
  }
  const isNew = !ev.google_id;
  let gid = ev.google_id;
  // Our own id is chosen before the first call, so a retry after a dropped connection finds the same event instead of making a duplicate.
  if (isNew) { gid = 'bardo' + crypto.randomBytes(10).toString('hex'); await db.run('UPDATE calendar_events SET google_id=? WHERE id=?', [gid, ev.id]); ev = { ...ev, google_id: gid }; }
  const body = gcal.toGoogle(ev); let res;
  if (isNew) { try { res = await gcal.insert({ ...body, id: gid }); } catch (e) { if (e.status !== 409) throw e; res = await gcal.patch(gid, body); } }
  else { try { res = await gcal.patch(gid, body); } catch (e) { if (e.status !== 404) throw e; res = await gcal.insert({ ...body, id: gid }); } }
  // Only mark clean if nobody edited the event while we were sending it.
  await db.run('UPDATE calendar_events SET dirty=0, google_updated=? WHERE id=? AND updated_at=?', [res.updated || null, ev.id, ev.updated_at]);
}

async function dropLocal(local) {
  await db.run('UPDATE lc_activities SET cal_event_id=NULL WHERE cal_event_id=?', [local.id]); // the activity stays, it just loses its calendar entry
  await db.run('DELETE FROM calendar_events WHERE id=?', [local.id]);
}
async function applyRemote(g, seen, out) {
  if (seen) seen.add(g.id);
  const local = await db.get('SELECT * FROM calendar_events WHERE google_id=?', [g.id]);
  if (g.status === 'cancelled') { if (local) { await dropLocal(local); out.deleted++; } return; }
  const f = gcal.fromGoogle(g); if (!f) return;
  if (local) {
    if (local.deleted || local.google_updated === g.updated) return;                              // pending delete here, or just our own change coming back
    if (local.dirty && local.updated_at > (Date.parse(g.updated) || 0)) return;                    // we changed it later: ours wins and is pushed next time
    await db.run('UPDATE calendar_events SET title=?,description=?,location=?,starts_at=?,ends_at=?,all_day=?,readonly=?,google_updated=?,dirty=0,updated_at=? WHERE id=?',
      [f.title, f.description, f.location, f.starts_at, f.ends_at, f.all_day, f.readonly, f.google_updated, now(), local.id]);
    if (local.ref_type === 'activity') await db.run('UPDATE lc_activities SET title=?,starts_at=?,ends_at=?,location=?,updated_at=? WHERE id=?', [f.title, f.starts_at, f.ends_at, f.location, now(), local.ref_id]);
    out.updated++; return;
  }
  try {
    await db.run('INSERT INTO calendar_events(title,description,location,kind,starts_at,ends_at,all_day,source,google_id,google_updated,readonly,dirty,deleted,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,0,0,?,?)',
      [f.title, f.description, f.location, 'event', f.starts_at, f.ends_at, f.all_day, 'google', g.id, f.google_updated, f.readonly, now(), now()]); out.created++;
  } catch (e) { if (!/unique|duplicate/i.test(String(e.message))) throw e; } // another sync run added it a moment ago
}
async function pull(out, forceFull) {
  let token = forceFull ? '' : await getSetting('gcal_sync_token'), pageToken, next; const full = !token, seen = full ? new Set() : null;
  for (let page = 0; page < 60; page++) {
    let r;
    try { r = await gcal.list({ showDeleted: 'true', singleEvents: 'false', maxResults: 250, syncToken: token || undefined, pageToken }); }
    catch (e) { if (e.status === 410 && token) { await setSetting('gcal_sync_token', ''); return pull(out, true); } throw e; } // Google forgot our place: start over
    for (const g of r.items || []) await applyRemote(g, seen, out);
    if (r.nextPageToken) { pageToken = r.nextPageToken; continue; }
    next = r.nextSyncToken; break;
  }
  if (full) { // a full listing is the truth: anything we hold that Google no longer has was deleted there
    for (const k of await db.all('SELECT * FROM calendar_events WHERE google_id IS NOT NULL AND dirty=0 AND deleted=0')) if (!seen.has(k.google_id)) { await dropLocal(k); out.deleted++; }
  }
  if (next) await setSetting('gcal_sync_token', next);
}

let running = null; // one sync at a time per server instance
async function sync({ ifOlderThan } = {}) {
  if (!gcal.configured()) return { configured: false };
  if (running) return running;
  const last = Number(await getSetting('gcal_last_sync')) || 0;
  if (ifOlderThan && now() - last < ifOlderThan) return { configured: true, skipped: true };
  running = (async () => {
    const out = { configured: true, ok: true, pushed: 0, created: 0, updated: 0, deleted: 0, errors: [] };
    try {
      for (const ev of await db.all('SELECT * FROM calendar_events WHERE dirty=1 AND readonly=0 ORDER BY updated_at LIMIT 100')) {
        try { await pushOne(ev); out.pushed++; } catch (e) { out.errors.push(`"${ev.title}": ${e.message}`); if ([0, 401, 403].includes(e.status)) throw e; }
      }
      await pull(out);
      await setSetting('gcal_last_sync', now()); await setSetting('gcal_last_error', out.errors[0] || '');
    } catch (e) { out.ok = false; out.error = e.message; await setSetting('gcal_last_error', e.message); }
    return out;
  })();
  try { return await running; } finally { running = null; }
}
// Used right after a change in Bardo: never fails the request, a failed push just stays pending until the next sync.
async function trySync() { try { if (!gcal.configured()) return null; const r = await sync(); return r.ok && !r.errors.length ? { ok: true } : { ok: false, error: r.error || r.errors[0] }; } catch (e) { return { ok: false, error: e.message }; } }

module.exports = { KINDS, status, listEvents, createEvent, updateEvent, deleteEvent, sync, getSetting, setSetting };
