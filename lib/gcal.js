'use strict';
// Minimal Google Calendar client for a service account. No dependencies: the login token is signed with node:crypto, calls use fetch.
//
// Setup (see README, "Google Calendar"):
//   GOOGLE_SERVICE_ACCOUNT_JSON  the key file contents (raw JSON, or the same JSON encoded as base64)
//   GOOGLE_CALENDAR_ID           the calendar to sync, shared with the service account email ("Make changes to events")
//   TZ_NAME                      optional, default Africa/Tunis (time zone sent with timed events)
// Test-only overrides: GOOGLE_API_BASE, GOOGLE_TOKEN_URL.
const crypto = require('crypto');

const DAY = 864e5, SCOPE = 'https://www.googleapis.com/auth/calendar';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token', DEFAULT_API = 'https://www.googleapis.com/calendar/v3';
class GError extends Error { constructor(status, message) { super(message); this.status = status; } }

// Reads the key whatever way it was pasted: raw JSON, base64, wrapped in quotes, or JSON whose private key contains real line breaks.
function parseKeyText(raw) {
  raw = String(raw || '').trim().replace(/^(['"`])([\s\S]*)\1$/, '$2').trim(); if (!raw) return null;
  if (!raw.startsWith('{')) { try { const d = Buffer.from(raw, 'base64').toString('utf8').trim(); if (d.startsWith('{')) raw = d; else return null; } catch { return null; } }
  try { const j = JSON.parse(raw); if (j.client_email && j.private_key) return { email: j.client_email, key: String(j.private_key).replace(/\\n/g, '\n'), tokenUri: j.token_uri }; } catch { /* try the tolerant reading below */ }
  const email = (raw.match(/"client_email"\s*:\s*"([^"]+)"/) || [])[1], key = (raw.match(/"private_key"\s*:\s*"(-----BEGIN[\s\S]*?-----END [A-Z ]+-----)(?:\\n|\n|\s)*"/) || [])[1], uri = (raw.match(/"token_uri"\s*:\s*"([^"]+)"/) || [])[1];
  return email && key ? { email, key: key.replace(/\\n/g, '\n'), tokenUri: uri } : null;
}
function credentials() {
  const url = process.env.GOOGLE_TOKEN_URL, k = parseKeyText(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  if (k) return { email: k.email, key: k.key, tokenUrl: url || k.tokenUri || DEFAULT_TOKEN_URL };
  if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) return { email: process.env.GOOGLE_CLIENT_EMAIL.trim(), key: process.env.GOOGLE_PRIVATE_KEY.trim().replace(/^"|"$/g, '').replace(/\\n/g, '\n'), tokenUrl: url || DEFAULT_TOKEN_URL };
  return null;
}
// The calendar can be given as its address (name@group.calendar.google.com), as the "cid" from a Google Calendar link (a base64 code starting with Y2 or Y3), or as a whole link.
function normalizeCalendarId(raw) {
  let v = String(raw || '').trim().replace(/^['"]|['"]$/g, ''); if (!v) return '';
  if (/^https?:\/\//i.test(v)) { try { const u = new URL(v); v = u.searchParams.get('cid') || u.searchParams.get('src') || (u.pathname.match(/\/ical\/([^/]+)\//) || [])[1] || v; v = decodeURIComponent(v); } catch { return v; } }
  if (!v.includes('@')) { try { const d = Buffer.from(v.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); if (/^[\w.+-]+@[\w.-]+$/.test(d)) return d; } catch { /* not base64 */ } }
  return v;
}
const calendarId = () => normalizeCalendarId(process.env.GOOGLE_CALENDAR_ID);
const configured = () => !!(credentials() && calendarId());
const serviceAccountEmail = () => (credentials() || {}).email || null;
const timeZone = () => process.env.TZ_NAME || 'Africa/Tunis';

const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
let cache = { value: null, exp: 0, email: null };
const resetTokenCache = () => { cache = { value: null, exp: 0, email: null }; };

async function accessToken(force) {
  const c = credentials(); if (!c) throw new GError(0, 'Google credentials are missing or not valid JSON.');
  if (!force && cache.value && cache.email === c.email && cache.exp > Date.now() + 60e3) return cache.value;
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64u(JSON.stringify({ iss: c.email, scope: SCOPE, aud: c.tokenUrl, iat, exp: iat + 3600 }));
  let sig; try { sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(c.key); } catch { throw new GError(0, 'The Google private key could not be read. Paste the whole key file unchanged.'); }
  const r = await fetch(c.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + b64u(sig) }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new GError(r.status, 'Google sign-in failed: ' + (j.error_description || j.error || r.statusText));
  cache = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, email: c.email };
  return cache.value;
}

async function request(method, pathname, { query, body } = {}, retried) {
  const url = new URL((process.env.GOOGLE_API_BASE || DEFAULT_API) + pathname);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  const res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + await accessToken(retried), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  if (res.status === 401 && !retried) return request(method, pathname, { query, body }, true); // token expired early: sign in again once
  if (res.status === 204) return {};
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (j.error && (j.error.message || j.error)) || res.statusText;
    throw new GError(res.status, res.status === 404 ? 'Calendar or event not found. Check GOOGLE_CALENDAR_ID and that the calendar is shared with the service account.' : res.status === 403 ? 'Google refused access. Share the calendar with the service account and allow "Make changes to events". (' + msg + ')' : String(msg));
  }
  return j;
}
const evPath = id => `/calendars/${encodeURIComponent(calendarId())}/events` + (id ? '/' + encodeURIComponent(id) : '');

// Bardo event row -> Google event body. All-day events use dates (end is exclusive, like Google); timed events use UTC instants plus the LC time zone.
function toGoogle(ev) {
  const iso = ms => new Date(ms).toISOString();
  const body = { summary: ev.title, description: ev.description || '', location: ev.location || '',
    extendedProperties: { private: { bardoId: String(ev.id), bardoRef: ev.ref_type ? `${ev.ref_type}:${ev.ref_id}` : '' } } };
  if (ev.all_day) { body.start = { date: iso(ev.starts_at).slice(0, 10) }; body.end = { date: iso(ev.ends_at).slice(0, 10) }; }
  else { body.start = { dateTime: iso(ev.starts_at), timeZone: timeZone() }; body.end = { dateTime: iso(ev.ends_at), timeZone: timeZone() }; }
  return body;
}
// Google event -> Bardo fields (null if it has no start). Recurring events are kept read-only: editing one occurrence from here would be ambiguous.
function fromGoogle(g) {
  const s = g.start || {}, e = g.end || {}; let starts, ends, all = 0;
  if (s.dateTime) { starts = Date.parse(s.dateTime); ends = e.dateTime ? Date.parse(e.dateTime) : starts + 36e5; }
  else if (s.date) { all = 1; starts = Date.parse(s.date + 'T00:00:00Z'); ends = e.date ? Date.parse(e.date + 'T00:00:00Z') : starts + DAY; }
  else return null;
  if (isNaN(starts) || isNaN(ends)) return null;
  return { title: String(g.summary || '(no title)').slice(0, 200), description: String(g.description || '').slice(0, 4000), location: String(g.location || '').slice(0, 300),
    starts_at: starts, ends_at: Math.max(ends, starts), all_day: all, readonly: g.recurrence || g.recurringEventId ? 1 : 0, google_updated: g.updated || null };
}

module.exports = {
  GError, normalizeCalendarId, parseKeyText, configured, serviceAccountEmail, calendarId, resetTokenCache, toGoogle, fromGoogle,
  insert: body => request('POST', evPath(), { body }),
  patch: (id, body) => request('PATCH', evPath(id), { body }),
  remove: id => request('DELETE', evPath(id)),
  list: query => request('GET', evPath(), { query }),
  ping: () => request('GET', `/calendars/${encodeURIComponent(calendarId())}`),
};
