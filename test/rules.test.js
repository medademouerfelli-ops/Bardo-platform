process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k';
const test = require('node:test'), assert = require('node:assert/strict');
const match = require('../lib/match'), core = require('../lib/core'), db = require('../lib/db');
const PAGE = `IT intern | Global Talent\nBackgrounds\nComputer sciences(Required)\nSkills\nAdaptability(Required)\nWeb Content(Required)\nBenefits\nAccommodation: Not provided\nPaid: Yes`;

test('product codes: GTa is Global Talent, GTe is Global Teacher', () => {
  assert.match(core.constants.PRODUCTS.GTa, /Talent/); assert.match(core.constants.PRODUCTS.GTe, /Teacher/);
  assert.equal(require('../lib/aiesec').analyze({ text: 'Global Teacher\nEnglish', url: 'https://aiesec.org/opportunity/global-teacher/1' }).fields.product, 'GTe');
});
test('labelled Backgrounds and Skills blocks are read with their Required level', () => {
  const d = match.extractDetails(PAGE);
  assert.deepEqual(d.backgrounds, ['IT & Computer Science']); assert.deepEqual(d.backgrounds_required, ['IT & Computer Science']);
  assert.deepEqual(d.skills_required, ['Adaptability', 'Web Content']); assert.equal(d.logistics.accommodation, false); assert.equal(d.logistics.stipend, true);
  assert.ok(!d.backgrounds.includes('Engineering'), 'no invented engineering background');
});
test('a CV with no IT background and no matching skills scores well under 60 for an IT opportunity', () => {
  const opp = { title: 'IT intern', product: 'GTa', country: 'Canada', duration_months: 3, start_date: '2027-01-10', skills: 'Adaptability, Web Content', description: PAGE, details: match.extractDetails(PAGE) };
  const hr = { product: 'GTa', field: 'Human resources', text: 'Recruitment assistant, onboarding, payroll, interviews and employee relations for a small company. '.repeat(3), regions: [], start_date: '2027-01-01', duration: '' };
  const it = { ...hr, field: 'Computer science', text: 'Web developer. Built web content management pages with JavaScript, adaptable in fast teams. '.repeat(3) };
  assert.ok(match.score(hr, opp).score < 60); assert.ok(match.score(it, opp).score >= 60);
  assert.equal(match.rankOpps(hr, [opp], { minScore: 60 }).length, 0); assert.equal(match.rankOpps(it, [opp], { minScore: 60 }).length, 1);
});
test('volunteering opportunities only go to volunteer CVs, and seasons are known', () => {
  const gv = { title: 'Teach kids', product: 'GV', country: 'Egypt', duration_months: 1.5, start_date: '2027-07-01', skills: 'English', description: 'x', details: match.extractDetails('x') };
  const cv = { text: 'English teaching volunteer with children. '.repeat(5), field: 'Education', regions: [], duration: '' };
  assert.equal(match.rankOpps({ ...cv, product: 'GTa' }, [gv], { anyProduct: true }).length, 0); assert.equal(match.rankOpps({ ...cv, product: '' }, [gv], { anyProduct: true }).length, 0);
  assert.equal(match.rankOpps({ ...cv, product: 'GV' }, [gv]).length, 1); assert.equal(match.rankEps(gv, [{ ...cv, product: 'GTa', id: 1 }, { ...cv, product: 'GV', id: 2 }], { anyProduct: true }).length, 1);
  assert.deepEqual(['2027-01-10', '2027-04-10', '2027-07-10', '2027-10-10', '2026-12-31'].map(match.seasonOf), ['Winter', 'Spring', 'Summer', 'Autumn', 'Winter']);
  assert.equal(match.passes({ ...gv, details: gv.details }, { seasons: ['Winter'] }), false); assert.equal(match.passes(gv, { seasons: ['Summer'] }), true);
});
test('existing databases get their product codes corrected once', async () => {
  await db.ready(); await db.run("UPDATE settings SET v=v WHERE k='codes_v2'");
  assert.equal((await db.get("SELECT product FROM departments WHERE id='oGTa'")).product, 'GTa');
  assert.match((await db.get("SELECT name FROM departments WHERE id='oGTe'")).name, /Teacher/);
});
