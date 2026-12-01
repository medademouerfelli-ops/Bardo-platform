'use strict';
process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k';
const test = require('node:test'), assert = require('node:assert/strict');
const match = require('../lib/match'), core = require('../lib/core'), aiesec = require('../lib/aiesec');

const PAGE = `Global Teacher - English Teaching in Cairo
Country: Egypt
Duration: 6 weeks
Requirements: Fluent English, good communication, studying Education or Languages. French is a plus.
What we offer: Accommodation is provided by the host family. Meals are included (breakfast and dinner). Airport pickup on arrival. We give visa support with the invitation letter. You get a certificate. Around 25 hours per week. Stipend 150 USD per month.`;

test('extractDetails reads logistics, backgrounds and languages', () => {
  const d = match.extractDetails(PAGE);
  assert.equal(d.logistics.accommodation, true); assert.equal(d.logistics.meals, true); assert.equal(d.logistics.pickup, true);
  assert.equal(d.logistics.visa, true); assert.equal(d.logistics.certificate, true); assert.equal(d.logistics.stipend, true);
  assert.equal(d.logistics.remote, null); assert.equal(d.hours_per_week, 25);
  assert.ok(d.languages.includes('English') && d.languages.includes('French'));
  assert.ok(d.backgrounds.includes('Education & Languages'));
  assert.match(d.stipend_note, /150/);
});
test('negations win over positives, silence stays null', () => {
  const d = match.extractDetails('This is an unpaid role. No accommodation. Meals are not provided. Nothing about visas.');
  assert.equal(d.logistics.stipend, false); assert.equal(d.logistics.accommodation, false); assert.equal(d.logistics.meals, false); assert.equal(d.logistics.visa, null);
});
test('filters keep, drop and require', () => {
  const yes = { title: 'A', product: 'GV', country: 'Egypt', duration_months: 1.5, start_date: '2027-01-10', details: match.extractDetails('Accommodation provided. Meals included.') };
  const no = { ...yes, details: match.extractDetails('No accommodation.') };
  const silent = { ...yes, details: match.extractDetails('A project.') };
  const f = { must: ['accommodation'] };
  assert.ok(match.passes(yes, f)); assert.ok(!match.passes(no, f)); assert.ok(match.passes(silent, f));
  assert.ok(!match.passes(silent, { ...f, unknown: 'drop' }));
  assert.ok(!match.passes(yes, { months_min: 3 })); assert.ok(match.passes(yes, { months_max: 2, regions: ['Egypt'] }));
  assert.ok(!match.passes(yes, { products: ['GTa'] })); assert.ok(match.passes(yes, { languages: ['French'] }));
});
test('background fit raises the score and a mismatch lowers it', () => {
  const opp = { title: 'Marketing intern', product: 'GTe', country: 'Poland', duration_months: 6, start_date: '2027-02-01', skills: 'Social Media', description: 'Run social media.', details: match.extractDetails('', { backgrounds: 'Marketing' }) };
  const base = { product: 'GTe', regions: [], start_date: '2027-01-15', duration: '3–6 months', motivation: '' };
  const fit = match.score({ ...base, field: 'Marketing and communication', text: 'Social media campaigns and branding for a student club. '.repeat(3) }, opp);
  const off = match.score({ ...base, field: 'Mechanical engineering', text: 'Social media campaigns for a student club. '.repeat(3) }, opp);
  assert.ok(fit.reasons.some(r => r.k === 'background' && r.ok === true)); assert.ok(off.reasons.some(r => r.k === 'background' && r.ok === false));
  assert.ok(fit.score > off.score);
});
test('stored details, auto details and filtered CV matching', async () => {
  await require('../lib/db').ready();
  const a = await core.createOpp({ title: 'Teaching in Cairo', product: 'GTa', country: 'Egypt', duration_months: 2, start_date: '2027-02-01', skills: 'English Teaching', description: PAGE, notify: false, details: { logistics: { accommodation: false }, backgrounds: ['Education & Languages'] } });
  const b = await core.createOpp({ title: 'Teaching in Giza', product: 'GTa', country: 'Egypt', duration_months: 2, start_date: '2027-02-01', skills: 'English Teaching', description: 'Teach English. Accommodation is provided. Meals are included.', notify: false });
  const opps = await core.listOpps(), oa = opps.find(o => o.id === a.id), ob = opps.find(o => o.id === b.id);
  assert.equal(oa.details.logistics.accommodation, false); assert.equal(oa.details.auto, false);
  assert.equal(ob.details.logistics.accommodation, true); assert.equal(ob.details.auto, false);
  const cv = 'English teaching volunteer, education student, communication and classroom experience. '.repeat(3);
  const all = await core.matchProfile({ text: cv, field: 'Education', product: 'GTa' });
  assert.ok(all.results.length >= 2);
  const f = await core.matchProfile({ text: cv, field: 'Education', product: 'GTa', filters: { must: ['accommodation'] } });
  assert.equal(f.results.length, all.results.length - 1); assert.ok(f.hidden === 1 && f.filtered === true);
  assert.ok(f.results.every(r => r.opp_id !== a.id));
  await core.updateOpp(a.id, { details: { logistics: { accommodation: true } } });
  assert.equal((await core.listOpps()).find(o => o.id === a.id).details.logistics.accommodation, true);
});
test('analyze returns details for the review dialog', () => {
  const r = aiesec.analyze({ text: PAGE, url: 'https://aiesec.org/opportunity/global-teacher/1', product: 'GTa' });
  assert.equal(r.fields.details.logistics.accommodation, true); assert.equal(r.fields.country, 'Egypt');
});
