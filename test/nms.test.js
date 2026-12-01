// National Membership Survey tracking, automatic reminders, announcements and activity reminders.
process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k'; process.env.BASE_URL = 'http://t';
const test = require('node:test'), assert = require('node:assert'), http = require('http');
const db = require('../lib/db'), tm = require('../lib/tm'), nms = require('../lib/nms'), core = require('../lib/core'), handler = require('../api/index.js');
const DAY = 864e5;
let srv, base;
const call = async (m, p, b, key = 'k') => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t) } catch { j = t } return { s: r.status, j }; };
const mails = kind => db.all('SELECT * FROM outbox WHERE kind=? ORDER BY id', [kind]);
test.before(async () => { await db.ready(); srv = http.createServer(handler); await new Promise(r => srv.listen(0, r)); base = 'http://localhost:' + srv.address().port;
  for (const [n, t] of [['Amal Ben Salah', 'Marketing'], ['Karim Trabelsi', 'Marketing'], ['Sonia Gharbi', 'Finance'], ['Nour Jebali', 'Finance']]) await tm.addLcMember({ name: n, email: n.split(' ')[0].toLowerCase() + '@lc.test', team: t });
  await tm.addLcMember({ name: 'No Mail', team: 'Finance' }); });
test.after(() => srv.close());

test('creating a survey invites every active member with an email, with the NMS wording and a personal link', async () => {
  const r = await call('POST', '/api/tm/nms', { title: 'National Membership Survey', link: 'https://forms.example.org/nms', closes_at: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10) });
  assert.equal(r.s, 201); assert.equal(r.j.members, 4); assert.equal(r.j.sent, 4);
  const m = await mails('nms'); assert.equal(m.length, 4); assert.match(m[0].body, /not an exam nor an investigation/); assert.match(m[0].body, /http:\/\/t\/nms\/[a-f0-9]{36}/); assert.match(m[0].body, /never sees your answers/);
  const bad = await call('POST', '/api/tm/nms', { link: 'nope' }); assert.equal(bad.s, 422);
});
test('a member confirms with the personal link, and it is idempotent', async () => {
  const row = await db.get("SELECT n.token,n.survey_id FROM nms_members n JOIN lc_members m ON m.id=n.member_id WHERE m.name='Amal Ben Salah'");
  const a = await fetch(base + '/nms/' + row.token), t = await a.text(); assert.equal(a.status, 200); assert.match(t, /Thank you, Amal/);
  assert.match(await (await fetch(base + '/nms/' + row.token)).text(), /already have you/);
  assert.equal((await fetch(base + '/nms/' + 'ab'.repeat(18))).status, 404);
  const d = (await call('GET', '/api/tm/nms/' + row.survey_id)).j; assert.equal(d.done, 1); assert.equal(d.pending, 3); assert.equal(d.rate, 25);
});
test('the daily job only reminds members who are still pending, and waits between reminders', async () => {
  const s = (await call('GET', '/api/tm/nms')).j.surveys[0];
  let r = await nms.runSurveyReminders(); assert.equal(r.affected, 0, 'invited a moment ago, nothing is due');
  await db.run('UPDATE nms_members SET last_sent_at=?', [Date.now() - 4 * DAY]);
  r = await nms.runSurveyReminders(); assert.equal(r.affected, 3); const rem = await mails('nms_reminder'); assert.equal(rem.length, 3); assert.ok(!rem.some(x => /amal/.test(x.to_addr)));
  assert.match(rem[0].subject, /Reminder/);
  r = await nms.runSurveyReminders(); assert.equal(r.affected, 0, 'not again the same day');
  // after the max number of reminders it stops
  await db.run('UPDATE nms_members SET sent=5, last_sent_at=?', [Date.now() - 9 * DAY]); r = await nms.runSurveyReminders(); assert.equal(r.affected, 0);
  // last call wording near the deadline
  await db.run('UPDATE nms_surveys SET closes_at=?, max_reminders=9 WHERE id=?', [Date.now() + 0.5 * DAY, s.id]); await db.run("UPDATE nms_members SET sent=2, last_sent_at=? WHERE status='pending'", [Date.now() - 2 * DAY]);
  r = await nms.runSurveyReminders(); assert.equal(r.affected, 3); assert.match((await mails('nms_reminder')).pop().subject, /Last call/);
});
test('marking by hand and importing a respondent list', async () => {
  const s = (await call('GET', '/api/tm/nms')).j.surveys[0], d0 = (await call('GET', '/api/tm/nms/' + s.id)).j, karim = d0.rows.find(r => r.name.startsWith('Karim'));
  assert.equal((await call('POST', `/api/tm/nms/${s.id}/done`, { ids: [karim.member_id] })).j.updated, 1);
  const imp = await call('POST', `/api/tm/nms/${s.id}/import`, { text: 'sonia@lc.test\nnour jebali\nstranger@x.org' }); assert.equal(imp.j.matched, 2); assert.deepEqual(imp.j.unmatched, ['stranger@x.org']);
  const d = (await call('GET', '/api/tm/nms/' + s.id)).j; assert.equal(d.done, 4); assert.equal(d.rate, 100);
  const before = (await mails('nms_reminder')).length; await nms.runSurveyReminders(); assert.equal((await mails('nms_reminder')).length, before);
  await call('POST', `/api/tm/nms/${s.id}/done`, { ids: [karim.member_id], done: false }); assert.equal((await call('GET', '/api/tm/nms/' + s.id)).j.pending, 1);
});
test('survey past its date closes itself; remind now refuses a closed survey', async () => {
  const s = (await call('GET', '/api/tm/nms')).j.surveys[0]; await db.run('UPDATE nms_surveys SET closes_at=? WHERE id=?', [Date.now() - 3 * DAY, s.id]);
  const r = await nms.runSurveyReminders(); assert.match(r.detail, /1 closed/); assert.equal((await call('POST', `/api/tm/nms/${s.id}/remind`)).s, 409);
  await call('POST', `/api/tm/nms/${s.id}/status`, { status: 'open' }); const n = await call('POST', `/api/tm/nms/${s.id}/remind`); assert.equal(n.j.sent, 1);
});
test('announcements go to the chosen audience only', async () => {
  const a = await call('POST', '/api/tm/announce', { subject: 'Team building on Saturday', body: 'Bring a friend from the LC.', to: 'team', team: 'Finance' }); assert.equal(a.j.sent, 2);
  const m = await mails('lc_notice'); assert.deepEqual(m.map(x => x.to_addr).sort(), ['nour@lc.test', 'sonia@lc.test']);
  assert.equal((await call('POST', '/api/tm/announce', { subject: 'Hi', body: 'x', to: 'all' })).s, 422);
  assert.equal((await call('POST', '/api/tm/announce', { subject: 'Hello all', body: 'Meeting today', to: 'all' })).j.sent, 4);
});
test('activity reminders: once per stage, skip members who declined', async () => {
  const id = (await tm.declareActivity({ title: 'General meeting', starts_at: Date.now() + 2.5 * DAY, declared_by: 'President', mandatory: true, invite: 'all' })).id;
  const mid = (await db.get("SELECT id FROM lc_members WHERE name='Karim Trabelsi'")).id; await tm.setAttendance(id, { [mid]: 'declined' });
  let r = await nms.runActivityReminders(); assert.equal(r.affected, 3, 'mandatory: 3 day stage, 4 invited with email minus 1 declined');
  assert.equal((await nms.runActivityReminders()).affected, 0);
  await db.run('UPDATE lc_activities SET starts_at=? WHERE id=?', [Date.now() + 20 * 36e5, id]); r = await nms.runActivityReminders(); assert.equal(r.affected, 3); assert.match((await mails('lc_reminder')).pop().subject, /^Tomorrow/);
  const far = (await tm.declareActivity({ title: 'Picnic', starts_at: Date.now() + 3 * DAY, declared_by: 'VP', mandatory: false })).id; assert.equal((await nms.runActivityReminders()).affected, 0, 'optional activities only get the day-before email');
});
