process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k'; process.env.BASE_URL = 'http://t';
const test = require('node:test'), assert = require('node:assert'), db = require('../lib/db'), core = require('../lib/core');
test('the team can add applicants with CVs, one by one and from a spreadsheet', async () => {
  await db.ready(); const am = await db.get("SELECT * FROM members WHERE role='am' AND active=1");
  const r = await core.addApplicant({ first_name: 'nour', last_name: 'ben amor', email: 'Nour@Gmail.com', phone: '+21620111222', university: 'ENIT', field: 'Computer science', interest: 'GTa', cv_text: 'Computer science student. Python, Django, SQL, Git, React. Built web apps and led a team of 4. English fluent, French native.' });
  const e = await db.get('SELECT * FROM eps WHERE id=?', [r.id]); assert.equal(e.first_name, 'Nour'); assert.equal(e.email, 'nour@gmail.com'); assert.equal(e.product, 'GTa'); assert.equal(e.capture_mode, 'online'); assert.ok(e.verified_at); assert.equal(e.status, 'assigned'); assert.ok(e.cv_text && JSON.parse(e.skills).python !== undefined || e.skills.includes('Python') || e.skills.toLowerCase().includes('python')); assert.ok(r.manager);
  assert.equal((await db.all("SELECT * FROM outbox WHERE ep_id=? AND kind='verify'", [r.id])).length, 0, 'no verification email goes to the applicant');
  await assert.rejects(core.addApplicant({ first_name: 'Nour', last_name: 'Xu', email: 'nour@gmail.com', phone: '+21620111222', university: 'U', field: 'F', interest: 'GTa' }), /already/);
  await assert.rejects(core.addApplicant({ first_name: 'A', last_name: '', email: 'bad', phone: '1', university: '', field: '', interest: '' }), /highlighted/);
  const g = await core.addApplicant({ first_name: 'Sami', last_name: 'Tr', email: 'sami@gmail.com', phone: '+21620111333', university: 'ISG', field: 'Business', interest: 'Teaching Internship', mode: 'guided', member_name: am.name, regions: 'Europe;Asia', duration: '3-6', year_of_study: '3rd' });
  const e2 = await db.get('SELECT * FROM eps WHERE id=?', [g.id]); assert.equal(e2.capture_mode, 'guided'); assert.equal(e2.am_id, am.id); assert.equal(e2.product, 'GTe'); assert.equal(e2.regions, 'Europe,Asia'); assert.equal(e2.year_of_study, '3rd Year');
  const imp = await core.importApplicants([{ first_name: 'Lina', last_name: 'Kh', email: 'lina@gmail.com', phone: '+21620111444', university: 'IHEC', field: 'Marketing', product: 'GV', cv: 'Marketing student with social media, Canva and content creation experience, volunteering with children.' }, { first_name: 'X' }, { first_name: 'Sami', last_name: 'Tr', email: 'sami@gmail.com', phone: '+21620111333', university: 'ISG', field: 'B', interest: 'GV' }]);
  assert.equal(imp.added, 1); assert.equal(imp.errors.length, 2);
});
