// End-to-end API test against a temporary in-memory SQLite database.
process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k'; process.env.BASE_URL = 'http://t';
const test = require('node:test'), assert = require('node:assert');
const server = require('../server');
let base; const K = { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' };
const call = async (m, p, b, h = K) => { const r = await fetch(base + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const form = (o = {}) => ({ first_name: 'lucas', last_name: 'SILVA', email: 'lucas@gmail.com', phone: '20123456', university: 'ENIT', field: 'Software engineering', year_of_study: '3rd Year', interest: 'Professional Internship', regions: ['Europe'], start_date: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10), duration: '6–12 months', motivation: 'Gaining international work experience', event_interest: 'Yes', join_interest: 'Yes', referral: 'University Event', understood: 'Yes', rating: 5, consent: true, ...o });
const CV = 'Software engineering student. Skills: Python, Django, SQL, JavaScript, React, web development. English and French. Scrum project management. President of the entrepreneurship club.';
test.before(async () => { await new Promise(r => server.listen(0, r)); base = 'http://localhost:' + server.address().port; });
test.after(() => server.close());

test('admin and public protection', async () => {
  assert.equal((await call('GET', '/api/stats', null, {})).s, 401);
  assert.equal((await call('GET', '/api/public/config', null, {})).s, 200);
});
test('validation messages and honeypot', async () => {
  const r = await call('POST', '/api/register', { first_name: 'a' }, { 'Content-Type': 'application/json' }); assert.equal(r.s, 422); assert.ok(r.j.errors.phone && r.j.errors.interest && r.j.errors.consent);
  assert.equal((await call('POST', '/api/register', form({ email: 'x@mailinator.com' }))).s, 422);
  assert.equal((await call('POST', '/api/register', { website: 'bot' })).s, 200);
});
let ep1, tok;
test('guided registration, verification, routing and emails', async () => {
  const cfg = (await call('GET', '/api/public/config')).j; assert.ok(cfg.ams.length);
  const r = await call('POST', '/api/register', form({ am: cfg.ams[0].code, cv_text: CV, campaign: 'isg-table' })); assert.equal(r.s, 201, JSON.stringify(r.j));
  assert.equal((await call('POST', '/api/register', form({ am: cfg.ams[0].code }))).s, 201, 'resend path for pending duplicate');
  const mails = (await call('GET', '/api/outbox')).j; tok = mails.find(m => m.kind === 'verify').body.match(/token=(\w+)/)[1];
  const v = await call('GET', '/verify?token=' + tok, null, {}); assert.equal(v.s, 200); assert.match(v.j, /Email confirmed/);
  const again = await call('GET', '/verify?token=' + tok, null, {}); assert.equal(again.s, 200); assert.match(again.j, /Already confirmed/); // second click or mail-scanner prefetch must not look like a failure
  const list = (await call('GET', '/api/eps')).j; ep1 = list[0];
  assert.equal(ep1.first_name, 'Lucas'); assert.equal(ep1.phone, '+21620123456'); assert.equal(ep1.product, 'GTe'); assert.equal(ep1.status, 'assigned'); assert.equal(ep1.dept_id, 'oGTe'); assert.equal(ep1.capture_mode, 'guided'); assert.ok(ep1.owner_name && ep1.am_name && ep1.cv_len > 0);
  const kinds = (await call('GET', '/api/outbox')).j.map(m => m.kind); for (const k of ['dept_assignment', 'ep_assigned', 'am_confirmed']) assert.ok(kinds.includes(k), k);
});
test('online registration without CV goes to the right product', async () => {
  const r = await call('POST', '/api/register', form({ email: 'sara@gmail.com', first_name: 'Sara', interest: 'Teaching Internship', referral: 'Instagram / Social Media', understood: '', rating: null, regions: ['Asia', 'Anywhere'], campaign: 'ig-post-3' })); assert.equal(r.s, 201, JSON.stringify(r.j));
  const m = (await call('GET', '/api/outbox')).j.find(x => x.kind === 'verify' && x.to_addr === 'sara@gmail.com'); await call('GET', '/verify?token=' + m.body.match(/token=(\w+)/)[1], null, {});
  const s = (await call('GET', '/api/eps')).j.find(e => e.first_name === 'Sara'); assert.equal(s.dept_id, 'oGTa'); assert.equal(s.capture_mode, 'online'); assert.equal(s.regions, 'Anywhere');
});
let opp;
test('opportunities: create, import, matching both directions, propose', async () => {
  const mk = (o) => ({ title: 'Web Developer Intern', product: 'GTe', country: 'Portugal', city: 'Lisbon', duration_months: 6, start_date: new Date(Date.now() + 70 * 864e5).toISOString().slice(0, 10), skills: 'Python, JavaScript, SQL', description: 'Build web apps', slots: 2, link: 'https://aiesec.org/x', ...o });
  assert.equal((await call('POST', '/api/opps', mk({ title: '' }))).s, 422);
  opp = (await call('POST', '/api/opps', mk())).j.id; assert.ok(opp);
  const imp = await call('POST', '/api/opps/import', { rows: [mk({ title: 'Marketing Intern', country: 'Egypt', skills: 'SEO' }), mk({ title: '', country: '' })] }); assert.equal(imp.j.added, 1); assert.equal(imp.j.errors.length, 1);
  const m = (await call('GET', `/api/opps/${opp}/match`)).j; assert.equal(m.results[0].ep_id, ep1.id); assert.ok(m.results[0].score >= 70, 'score ' + m.results[0].score); assert.ok(m.results[0].matched.includes('Python'));
  assert.ok((await call('GET', '/api/outbox')).j.some(x => x.kind === 'opp_alert'), 'department alerted on new opportunity');
  const cv = await call('POST', '/api/match/profile', { text: CV, regions: ['Europe'], duration: '6–12 months', product: 'GTe' }); assert.equal(cv.j.results[0].opp_id, opp);
  const own = (await call('GET', `/api/eps/${ep1.id}/match`)).j; assert.equal(own.results[0].opp_id, opp);
  const pr = await call('POST', '/api/applications', { ep_id: ep1.id, opp_id: opp, score: 90 }); assert.ok(pr.j.id); assert.ok((await call('POST', '/api/applications', { ep_id: ep1.id, opp_id: opp })).j.already);
  assert.ok((await call('GET', '/api/outbox')).j.some(x => x.kind === 'proposal'));
  await call('POST', `/api/applications/${pr.j.id}/status`, { status: 'accepted' }); assert.equal((await call('GET', `/api/eps/${ep1.id}`)).j.ep.status, 'matched');
  const o = (await call('GET', '/api/opps')).j.find(x => x.id === opp); assert.equal(o.filled, 1); assert.equal(o.slots_left, 1);
});
test('status, cv, account, reassign, team', async () => {
  await call('POST', `/api/eps/${ep1.id}/status`, { status: 'contacted' }); assert.equal((await call('POST', `/api/eps/${ep1.id}/cv`, { text: 'short' })).s, 400);
  assert.equal((await call('POST', `/api/eps/${ep1.id}/account`, { value: true })).s, 200);
  const t = (await call('GET', '/api/team')).j; const other = t.members.find(m => m.dept_id === 'oGTe' && m.id !== ep1.member_id); assert.equal((await call('POST', `/api/eps/${ep1.id}/reassign`, { member_id: other.id })).s, 200);
  const am = await call('POST', '/api/team/member', { name: 'Nour Ben Ali', email: 'nour@x.tn', role: 'am' }); assert.equal(am.j.code, 'nour');
});
test('automations', async () => {
  const a = (await call('GET', '/api/automations')).j; assert.equal(a.items.length, 8);
  for (const i of a.items) { const r = await call('POST', `/api/automations/${i.id}/run`); assert.equal(r.s, 200, i.id); }
  assert.equal((await call('GET', '/api/cron/daily', null, {})).s, 401); assert.equal((await call('GET', '/api/cron/daily')).s, 200);
});
test('stats are consistent', async () => {
  const s = (await call('GET', '/api/stats')).j; assert.equal(s.total, 2); assert.equal(s.funnel[0].count, 2); assert.equal(s.channels.mode[0].count, 1); assert.ok(s.supplyDemand.length >= 1); assert.ok(s.products.find(p => p.id === 'GTe').captured === 1);
  assert.ok(s.ams.some(a => a.count === 1 && a.avgRating === 5));
});

test('team import: validates rows, pauses the example team, and routes to the new members', async () => {
  const r = await call('POST', '/api/team/import', { pause_existing: true, rows: [
    { name: 'Amira Ben Salah', email: 'amira@x.org', role: 'product', dept_id: 'oGV', capacity: '8' },
    { name: 'Amira Again', email: 'AMIRA@x.org', role: 'product', dept_id: 'oGV' },      // duplicate email
    { name: 'Bad Dept', email: 'bad@x.org', role: 'product', dept_id: 'nope' },          // unknown department
    { name: 'Mehdi Gharbi', email: 'mehdi@x.org', role: 'am' },                          // attraction manager, no department needed
  ] });
  assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.added, 2); assert.equal(r.j.errors.length, 2); assert.ok(r.j.paused > 0);
  assert.equal((await call('POST', '/api/team/import', { rows: [] })).s, 400);
  const active = (await call('GET', '/api/team')).j.members.filter(m => m.active);
  assert.deepEqual(active.map(m => m.email).sort(), ['amira@x.org', 'mehdi@x.org']);
  const reg = async email => { const q = await call('POST', '/api/register', form({ email, interest: email.startsWith('gv') ? 'Volunteering Internship' : 'Professional Internship' })); assert.equal(q.s, 201, JSON.stringify(q.j));
    const m = (await call('GET', '/api/outbox')).j.find(x => x.kind === 'verify' && x.to_addr === email); await call('GET', '/verify?token=' + m.body.match(/token=(\w+)/)[1], null, {}); return (await call('GET', '/api/eps')).j.find(e => e.email === email); };
  const gv = await reg('gv-team-import@gmail.com'); assert.equal(gv.owner_name, 'Amira Ben Salah');
  const gte = await reg('gte-team-import@gmail.com'); assert.equal(gte.status, 'assigned'); assert.ok(!gte.owner_name, 'no active oGTe member: applicant is still assigned, to the department');
  const dept = (await call('GET', '/api/outbox')).j.find(x => x.kind === 'dept_assignment' && /gte-team-import/.test(x.subject + x.body)); assert.match(dept.to_addr, /^ogte@/);
});
