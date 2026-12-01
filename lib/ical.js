'use strict';
// Reads a calendar from its iCal address (Google Calendar: Settings > your calendar > "Secret address in iCal format"). Read-only: it needs no Google Cloud project.
// Handles folded lines, UTC / zoned / all-day times, escaped text and the common repeat rules (daily, weekly with days, monthly, yearly, COUNT, UNTIL, EXDATE) plus changed or cancelled single occurrences.
const DAY = 864e5, HOUR = 36e5, MAX_BYTES = 4e6;
const timeZone = () => process.env.TZ_NAME || 'Africa/Tunis';
const icalUrl = () => (process.env.GOOGLE_ICAL_URL || '').trim().replace(/^webcal:/i, 'https:');
const configured = () => /^https:\/\//i.test(icalUrl());

const unescapeText = s => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
function unfold(text) { return String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n'); }
function parseLine(line) {
  const i = (() => { let q = false; for (let k = 0; k < line.length; k++) { if (line[k] === '"') q = !q; else if (line[k] === ':' && !q) return k; } return -1; })();
  if (i < 0) return null; const head = line.slice(0, i), value = line.slice(i + 1), parts = head.split(';'), params = {};
  for (const p of parts.slice(1)) { const [k, ...v] = p.split('='); params[k.toUpperCase()] = v.join('=').replace(/^"|"$/g, ''); }
  return { name: parts[0].toUpperCase(), params, value };
}
// Offset in ms of a time zone at a UTC instant (positive east of UTC).
function tzOffset(tz, utc) {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }), p = {};
    for (const x of f.formatToParts(new Date(utc))) p[x.type] = Number(x.value);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utc / 1000) * 1000;
  } catch { return 0; }
}
const zonedToUtc = (wall, tz) => { if (!tz || tz === 'UTC') return wall; let u = wall - tzOffset(tz, wall); u = wall - tzOffset(tz, u); return u; };
// A date value -> { wall, tz, allDay } where wall is the clock reading as if it were UTC.
function parseDate(value, params) {
  const m = String(value).trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/); if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)), allDay = !m[4] || params.VALUE === 'DATE';
  return { wall, allDay, tz: allDay ? null : m[7] ? 'UTC' : (params.TZID || timeZone()) };
}
const toUtc = d => d.allDay ? d.wall : zonedToUtc(d.wall, d.tz);
function parseDuration(v) { const m = String(v).match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/); return m ? (m[1] === '-' ? -1 : 1) * (((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY + (+m[4] || 0) * HOUR + (+m[5] || 0) * 6e4 + (+m[6] || 0) * 1e3) : null; }

function blocks(text) {
  const out = []; let cur = null, depth = 0;
  for (const raw of unfold(text)) {
    const l = parseLine(raw); if (!l) continue;
    if (l.name === 'BEGIN' && l.value.toUpperCase() === 'VEVENT') { cur = { props: [], alarms: 0 }; depth = 0; continue; }
    if (!cur) continue;
    if (l.name === 'BEGIN') { depth++; continue; } if (l.name === 'END') { if (l.value.toUpperCase() === 'VEVENT' && depth === 0) { out.push(cur); cur = null; } else depth--; continue; }
    if (depth === 0) cur.props.push(l);
  }
  return out;
}
const first = (b, n) => b.props.find(p => p.name === n);
const all = (b, n) => b.props.filter(p => p.name === n);
const DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// Wall-clock start times of a repeating event inside [from, to] (wall values as if UTC).
function occurrences(startWall, rule, exdates, from, to) {
  const r = {}; for (const kv of String(rule).split(';')) { const [k, v] = kv.split('='); r[k.toUpperCase()] = v; }
  const freq = r.FREQ, step = Math.max(1, parseInt(r.INTERVAL) || 1), count = parseInt(r.COUNT) || 0, until = r.UNTIL ? (parseDate(r.UNTIL, {}) || {}).wall : null, out = [];
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [startWall];
  const s = new Date(startWall), h = startWall % DAY, byday = r.BYDAY ? r.BYDAY.split(',') : null, bymd = r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number) : null; let n = 0;
  const push = w => { if (until !== null && until !== undefined && w > until + DAY - 1) return false; if (w < startWall) return true; n++; if (count && n > count) return false; if (!exdates.has(w) && w >= from && w <= to) out.push(w); return w <= to; };
  const limit = Math.min(to, until != null ? until + DAY : to);
  if (freq === 'DAILY') { for (let w = startWall, i = 0; w <= limit && i < 5000; w += step * DAY, i++) if (!push(w)) break; }
  else if (freq === 'WEEKLY') {
    const days = (byday || [DOW[s.getUTCDay()]]).map(d => DOW.indexOf(d.slice(-2))).filter(d => d >= 0).sort((a, b) => a - b), weekStart = startWall - h - s.getUTCDay() * DAY;
    outer: for (let wk = weekStart, i = 0; wk <= limit && i < 1000; wk += step * 7 * DAY, i++) for (const d of days) if (!push(wk + d * DAY + h)) break outer;
  } else if (freq === 'MONTHLY') {
    outer2: for (let i = 0, y = s.getUTCFullYear(), mo = s.getUTCMonth(); i < 400; i++, mo += step) {
      const first = Date.UTC(y, mo, 1), dim = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate(); if (first > limit) break; let days = [];
      if (byday) for (const b of byday) { const m = b.match(/^([+-]?\d)?(SU|MO|TU|WE|TH|FR|SA)$/); if (!m) continue; const dow = DOW.indexOf(m[2]), list = []; for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, mo, d)).getUTCDay() === dow) list.push(d); if (!m[1]) days.push(...list); else { const k = +m[1]; const d = k > 0 ? list[k - 1] : list[list.length + k]; if (d) days.push(d); } }
      else if (bymd) days = bymd.map(d => d < 0 ? dim + d + 1 : d).filter(d => d >= 1 && d <= dim); else if (s.getUTCDate() <= dim) days = [s.getUTCDate()];
      for (const d of days.sort((a, b) => a - b)) if (!push(Date.UTC(y, mo, d) + h)) break outer2;
    }
  } else { for (let i = 0, y = s.getUTCFullYear(); i < 200; i++, y += step) { const w = Date.UTC(y, s.getUTCMonth(), s.getUTCDate()) + h; if (w > limit) break; if (!push(w)) break; } }
  return out;
}

// Returns [{ key, title, description, location, starts_at, ends_at, all_day, recurring }] for events overlapping [from, to] (UTC ms).
function parse(text, from, to) {
  const bs = blocks(text), masters = [], overrides = new Map(), out = [];
  for (const b of bs) { (first(b, 'RECURRENCE-ID') ? (() => { const id = first(b, 'RECURRENCE-ID'), d = parseDate(id.value, id.params), uid = (first(b, 'UID') || {}).value; if (d) overrides.set(uid + '|' + toUtc(d), b); })() : masters.push(b)); }
  const mk = (b, startWall, startD, durMs, key, recurring) => {
    const st = (first(b, 'STATUS') || {}).value; if (st && st.toUpperCase() === 'CANCELLED') return;
    const s = startD.allDay ? startWall : zonedToUtc(startWall, startD.tz), e = s + durMs; if (e < from || s > to) return;
    out.push({ key, title: unescapeText((first(b, 'SUMMARY') || {}).value) || '(no title)', description: unescapeText((first(b, 'DESCRIPTION') || {}).value).slice(0, 4000), location: unescapeText((first(b, 'LOCATION') || {}).value).slice(0, 300), starts_at: s, ends_at: Math.max(e, s), all_day: startD.allDay ? 1 : 0, recurring });
  };
  for (const b of masters) {
    const uid = (first(b, 'UID') || {}).value; const sp = first(b, 'DTSTART'); if (!sp || !uid) continue; const sd = parseDate(sp.value, sp.params); if (!sd) continue;
    const ep = first(b, 'DTEND'), dp = first(b, 'DURATION'); let dur = ep ? (() => { const d = parseDate(ep.value, ep.params); return d ? toUtc(d) - toUtc(sd) : null; })() : null;
    if (dur === null && dp) dur = parseDuration(dp.value); if (dur === null || dur < 0) dur = sd.allDay ? DAY : HOUR;
    const rule = first(b, 'RRULE');
    if (!rule) { mk(b, sd.wall, sd, dur, uid, false); continue; }
    const ex = new Set(); for (const x of all(b, 'EXDATE')) for (const v of x.value.split(',')) { const d = parseDate(v, x.params); if (d) ex.add(d.wall); }
    // look a little wider than the window so a long event that began earlier is not lost
    const fromWall = from - 2 * DAY + (sd.allDay ? 0 : tzOffset(sd.tz === 'UTC' ? 'UTC' : sd.tz, from)), toWall = to + 2 * DAY + (sd.allDay ? 0 : tzOffset(sd.tz === 'UTC' ? 'UTC' : sd.tz, to));
    for (const w of occurrences(sd.wall, rule.value, ex, fromWall - dur, toWall)) {
      const inst = sd.allDay ? w : zonedToUtc(w, sd.tz), ov = overrides.get(uid + '|' + inst), key = uid + '_' + new Date(inst).toISOString().replace(/[-:.]/g, '').slice(0, 15);
      if (ov) { const op = first(ov, 'DTSTART'), od = op && parseDate(op.value, op.params); if (od) { const oe = first(ov, 'DTEND'), oed = oe && parseDate(oe.value, oe.params); mk(ov, od.wall, od, oed ? toUtc(oed) - toUtc(od) : dur, key, true); continue; } }
      mk(b, w, sd, dur, key, true);
    }
  }
  return out;
}

async function fetchFeed() {
  const res = await fetch(icalUrl(), { headers: { 'User-Agent': 'AIESEC-Bardo/1.0', Accept: 'text/calendar,*/*' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(res.status === 404 || res.status === 403 ? `Google did not accept the iCal address (${res.status}). Copy the “Secret address in iCal format” again. If you reset it in Google, the old one stops working.` : `The iCal address answered ${res.status}.`);
  const buf = Buffer.from(await res.arrayBuffer()); if (buf.length > MAX_BYTES) throw new Error('The calendar file is too large to read.');
  const t = buf.toString('utf8'); if (!/BEGIN:VCALENDAR/i.test(t)) throw new Error('That address did not return a calendar. Use the “Secret address in iCal format”, not the public web page link.');
  return t;
}
module.exports = { configured, icalUrl, parse, fetchFeed, zonedToUtc, parseDate };
