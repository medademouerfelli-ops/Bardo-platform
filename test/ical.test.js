// iCal read-only calendar, calendar id and key tolerance.
process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k'; process.env.BASE_URL = 'http://t';
const test = require('node:test'), assert = require('node:assert'), http = require('http');
const ical = require('../lib/ical'), gcal = require('../lib/gcal');
const T = (a, b) => ({ from: Date.parse(a), to: Date.parse(b) });
const feed = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:gm1', 'DTSTART;TZID=Africa/Tunis:20261202T180000', 'DTEND;TZID=Africa/Tunis:20261202T200000', 'RRULE:FREQ=WEEKLY;BYDAY=WE', 'EXDATE;TZID=Africa/Tunis:20261209T180000', 'SUMMARY:General meeting', 'LOCATION:Room 4\\, Faculty', 'DESCRIPTION:Agenda\\nbudget', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:gm1', 'RECURRENCE-ID;TZID=Africa/Tunis:20261216T180000', 'DTSTART;TZID=Africa/Tunis:20261216T190000', 'DTEND;TZID=Africa/Tunis:20261216T210000', 'SUMMARY:General meeting (moved)', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:dl1', 'DTSTART;VALUE=DATE:20261210', 'DTEND;VALUE=DATE:20261211', 'SUMMARY:NMS deadline', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:utc1', 'DTSTART:20261203T090000Z', 'DURATION:PT90M', 'SUMMARY:Call with ' , ' the HQ', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:mon1', 'DTSTART:20261105T100000Z', 'DTEND:20261105T110000Z', 'RRULE:FREQ=MONTHLY;BYDAY=1TH;COUNT=3', 'SUMMARY:EB monthly', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:gone1', 'DTSTART:20261204T090000Z', 'STATUS:CANCELLED', 'SUMMARY:Cancelled', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');

test('parses zoned, all-day and UTC events, escapes and folded lines', () => {
  const w = T('2026-11-25', '2027-01-15'), ev = ical.parse(feed, w.from, w.to), by = k => ev.filter(e => e.key.startsWith(k));
  const gm = by('gm1').map(e => [new Date(e.starts_at).toISOString(), e.title]);
  assert.deepEqual(gm.map(x => x[0]), ['2026-12-02T17:00:00.000Z', '2026-12-16T18:00:00.000Z', '2026-12-23T17:00:00.000Z', '2026-12-30T17:00:00.000Z', '2027-01-06T17:00:00.000Z', '2027-01-13T17:00:00.000Z'], 'Dec 9 excluded, Dec 16 moved to 19:00 local');
  assert.equal(gm[1][1], 'General meeting (moved)'); assert.equal(by('gm1')[0].location, 'Room 4, Faculty'); assert.equal(by('gm1')[0].description, 'Agenda\nbudget');
  const dl = by('dl1')[0]; assert.equal(dl.all_day, 1); assert.equal(new Date(dl.starts_at).toISOString(), '2026-12-10T00:00:00.000Z');
  const u = by('utc1')[0]; assert.equal(u.ends_at - u.starts_at, 90 * 6e4); assert.equal(u.title, 'Call with the HQ');
  assert.equal(by('gone1').length, 0);
  assert.equal(by('mon1').length, 2, 'first Thursdays: Dec 3 and Jan 7 in the window (Nov 5 is before it)'); 
});
test('serves a feed and Bardo copies it, then drops what disappeared', async () => {
  let body = feed; const srv = http.createServer((q, r) => { if (q.url === '/missing') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': 'text/calendar' }); r.end(body); }); await new Promise(r => srv.listen(0, r));
  process.env.GOOGLE_ICAL_URL = `http://localhost:${srv.address().port}/x.ics`;
  assert.equal(ical.configured(), false, 'plain http is refused: only https or webcal addresses count');
  process.env.GOOGLE_ICAL_URL = 'webcal://example.invalid/x.ics'; assert.equal(ical.icalUrl(), 'https://example.invalid/x.ics'); assert.equal(ical.configured(), true);
  const realFetch = global.fetch; global.fetch = (u, o) => realFetch(String(u).replace(/^https:\/\/example\.invalid/, `http://localhost:${srv.address().port}`), o);
  const db = require('../lib/db'), cal = require('../lib/cal'); await db.ready();
  try {
    let r = await cal.sync(); assert.equal(r.ok, true); assert.equal(r.mode, 'ical'); assert.ok(r.created >= 8, 'created ' + r.created);
    const st = await cal.status(); assert.equal(st.mode, 'ical'); assert.equal(st.configured, true);
    const n = Number((await db.get("SELECT COUNT(*) c FROM calendar_events WHERE google_id LIKE 'ical:%'")).c);
    r = await cal.sync(); assert.equal(r.created, 0); assert.equal(r.updated, 0); assert.equal(Number((await db.get("SELECT COUNT(*) c FROM calendar_events WHERE google_id LIKE 'ical:%'")).c), n);
    body = feed.replace('NMS deadline', 'NMS new deadline').replace('SUMMARY:Call with ', 'SUMMARY:Call with x').split('\r\n').filter(l => !/UID:gm1/.test(l) || true).join('\r\n'); r = await cal.sync(); assert.ok(r.updated >= 1);
    const ro = await db.get("SELECT id FROM calendar_events WHERE title='NMS new deadline'"); await assert.rejects(() => cal.updateEvent(ro.id, { title: 'x' }), /only be changed there/);
    body = 'not a calendar'; r = await cal.sync(); assert.equal(r.ok, false); assert.match(r.error, /did not return a calendar/); assert.match((await cal.status()).lastError, /did not return/);
    const d = await cal.diagnose(); assert.equal(d.ok, false);
  } finally { global.fetch = realFetch; srv.close(); delete process.env.GOOGLE_ICAL_URL; }
});
test('calendar id from a link, cid code or address; key in several pasted shapes', () => {
  const addr = 'c_27585e84bb9131748428880172af6a5720e84719e2d7fb20e96796621c43ac4c@group.calendar.google.com', cid = Buffer.from(addr).toString('base64').replace(/=+$/, '');
  assert.equal(gcal.normalizeCalendarId(cid), addr); assert.equal(gcal.normalizeCalendarId(`https://calendar.google.com/calendar/u/0/r/month/2026/6/1?cid=${cid}&fbclid=zz`), addr);
  assert.equal(gcal.normalizeCalendarId('  lc@gmail.com '), 'lc@gmail.com'); assert.equal(gcal.normalizeCalendarId(`https://calendar.google.com/calendar/ical/${encodeURIComponent(addr)}/private-abc/basic.ics`), addr); assert.equal(gcal.normalizeCalendarId(''), '');
  const { privateKey } = require('crypto').generateKeyPairSync('rsa', { modulusLength: 2048 }), pem = privateKey.export({ type: 'pkcs8', format: 'pem' }), j = { client_email: 'b@p.iam.gserviceaccount.com', private_key: pem };
  const shapes = [JSON.stringify(j), `'${JSON.stringify(j)}'`, Buffer.from(JSON.stringify(j)).toString('base64'), `{\n "client_email": "b@p.iam.gserviceaccount.com",\n "private_key": "${pem}"\n}`];
  for (const sh of shapes) { const k = gcal.parseKeyText(sh); assert.ok(k && k.email === j.client_email && k.key.startsWith('-----BEGIN PRIVATE KEY-----\n') && require('crypto').createSign('RSA-SHA256').update('x').sign(k.key).length > 0); }
  assert.equal(gcal.parseKeyText('garbage'), null);
});
