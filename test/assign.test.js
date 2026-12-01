process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k'; process.env.BASE_URL = 'http://t'; process.env.SKIP_DNS = '1';
const test = require('node:test'), assert = require('node:assert'), db = require('../lib/db'), core = require('../lib/core');
const form = (n, o = {}) => ({ first_name: 'Ep' + n, last_name: 'Test', email: `ep${n}@gmail.com`, phone: '20123456', university: 'ENIT', field: 'Software', year_of_study: '3rd Year', interest: 'Professional Internship', regions: ['Europe'], start_date: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10), duration: '6–12 months', motivation: 'Gaining international work experience', event_interest: 'Yes', join_interest: 'Yes', referral: 'University Event', understood: 'Yes', rating: 5, consent: true, ...o });
const confirm = async n => { await core.register(form(n)); const e = await db.get('SELECT * FROM eps WHERE email=?', [`ep${n}@gmail.com`]); await core.verify(e.verify_token); return db.get('SELECT * FROM eps WHERE id=?', [e.id]); };
test('department assignment rules: automatic, manual, always one person', async () => {
  await db.ready(); const ms = await db.all("SELECT * FROM members WHERE role='product' AND dept_id='oGTa' AND active=1"); assert.ok(ms.length >= 2);
  assert.equal((await core.team()).departments.find(d => d.id === 'oGTa').assign_mode, 'auto');
  assert.ok((await confirm(1)).member_id, 'automatic gives a manager');
  await core.setAssignMode('oGTa', 'manual'); const e2 = await confirm(2); assert.equal(e2.member_id, null); assert.equal(e2.status, 'assigned'); assert.equal(e2.dept_id, 'oGTa');
  assert.ok((await core.stats()).alerts.some(a => a.filter === 'nomgr'), 'dashboard flags applicants without a manager');
  await core.setAssignMode('oGTa', 'member:' + ms[1].id); assert.equal((await confirm(3)).member_id, ms[1].id); assert.equal((await confirm(4)).member_id, ms[1].id);
  await core.updateMember(ms[1].id, { active: false }); const e5 = await confirm(5); assert.ok(e5.member_id && e5.member_id !== ms[1].id, 'paused person is skipped, falls back to balancing');
  const r = await core.assignMany([e2.id], 'auto'); assert.equal(r.assigned, 1); assert.ok((await db.get('SELECT member_id FROM eps WHERE id=?', [e2.id])).member_id);
  await assert.rejects(core.setAssignMode('oGTa', 'member:99999'), /active team member/); await assert.rejects(core.setAssignMode('oGTa', 'weird'), /Unknown/); await assert.rejects(core.setAssignMode('NOPE', 'auto'), /not found/);
});
