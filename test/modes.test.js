process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k'; process.env.BASE_URL = 'http://t';
const test = require('node:test'), assert = require('node:assert'), db = require('../lib/db'), core = require('../lib/core');
const form = (n, o = {}) => ({ first_name: 'Ep' + n, last_name: 'Test', email: `m${n}@gmail.com`, phone: '20123456', university: 'ENIT', field: 'Software', year_of_study: '3rd Year', interest: 'Professional Internship', regions: ['Europe'], start_date: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10), duration: '6–12 months', motivation: 'Gaining international work experience', event_interest: 'Yes', join_interest: 'Yes', referral: 'Instagram / Social Media', consent: true, ...o });
const row = n => db.get('SELECT * FROM eps WHERE email=?', [`m${n}@gmail.com`]);
test('online forms never ask for a manager or rating; guided forms require both', async () => {
  await db.ready(); const am = await db.get("SELECT * FROM members WHERE role='am' AND active=1");
  // online: even when they say they heard about us at a university event or from a member, nothing else is required and stray values are dropped
  await core.register(form(1, { mode: 'online', referral: 'University Event', member_name: 'Someone', rating: 5, understood: 'Yes' })); let e = await row(1);
  assert.equal(e.capture_mode, 'online'); assert.equal(e.rating, null); assert.ok(!e.member_name); assert.equal(e.am_id, null);
  await core.register(form(2, { referral: 'AIESEC Member' })); assert.equal((await row(2)).capture_mode, 'online');
  // guided at a university: manager name and rating are required
  await assert.rejects(core.register(form(3, { mode: 'guided' })), err => !!(err.extra && err.extra.errors.member_name && err.extra.errors.rating && err.extra.errors.understood));
  await core.register(form(4, { mode: 'guided', member_name: am.name.toUpperCase(), rating: 4, understood: 'Yes' })); e = await row(4);
  assert.equal(e.capture_mode, 'guided'); assert.equal(e.am_id, am.id); assert.equal(e.rating, 4);
  await core.register(form(5, { mode: 'guided', member_name: 'Unknown Helper', rating: 5, understood: 'Yes' })); e = await row(5); assert.equal(e.capture_mode, 'guided'); assert.equal(e.am_id, null); assert.equal(e.member_name, 'Unknown Helper');
  // personal link
  await core.register(form(6, { am: am.code, rating: 5, understood: 'Yes' })); assert.equal((await row(6)).am_id, am.id);
  const g = await core.stats({ mode: 'guided' }), o = await core.stats({ mode: 'online' }); assert.equal(g.total, 3); assert.equal(o.total, 2);
});
