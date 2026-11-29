// The aiesec.org reader is tested against a local server that serves pages in the shapes the real site might use. Whether the real aiesec.org
// lets a server read its pages can only be checked with a real link.
process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k';
const test = require('node:test'), assert = require('node:assert'), aiesec = require('../lib/aiesec');
const page = (head, body) => `<html><head>${head}</head><body>${body}</body></html>`;
test('link validation: only https aiesec.org opportunity pages', () => {
  assert.deepEqual(aiesec.parseUrl('https://aiesec.org/opportunity/global-teacher/1332209?utm=1#x'), { url: 'https://aiesec.org/opportunity/global-teacher/1332209', slug: 'global-teacher', id: '1332209', product: 'GTa' });
  assert.equal(aiesec.parseUrl('https://www.aiesec.org/opportunity/global-talent/5').product, 'GTe'); assert.equal(aiesec.parseUrl('https://aiesec.org/opportunity/global-volunteer/9').product, 'GV');
  for (const bad of ['http://aiesec.org/opportunity/global-teacher/1', 'https://evil.com/opportunity/global-teacher/1', 'https://aiesec.org.evil.com/opportunity/global-teacher/1', 'https://aiesec.org/search', 'not a url', 'https://169.254.169.254/opportunity/x/1']) assert.throws(() => aiesec.parseUrl(bad), /aiesec|address|opportunity/i, bad);
});
test('reads JSON-LD job postings', () => {
  const ld = { '@type': 'JobPosting', title: 'English Teacher', description: '<p>Teach spoken English to students aged 12 to 20.</p><p>Requirements: good spoken English, lesson planning, a friendly personality.</p>', validThrough: '2027-01-31T00:00:00Z', jobLocation: { address: { addressCountry: 'Sri Lanka', addressLocality: 'Millewa' } } };
  const r = aiesec.analyze({ html: page(`<script type="application/ld+json">${JSON.stringify(ld)}</script><title>English Teacher | AIESEC</title>`, '<h1>English Teacher</h1>'), url: 'https://aiesec.org/opportunity/global-teacher/1', product: 'GTa' });
  assert.equal(r.fields.title, 'English Teacher'); assert.equal(r.fields.country, 'Sri Lanka'); assert.equal(r.fields.city, 'Millewa'); assert.equal(r.fields.deadline, '2027-01-31'); assert.equal(r.fields.product, 'GTa');
  assert.match(r.fields.description, /spoken English/); assert.ok(r.fields.skills.toLowerCase().includes('english')); assert.ok(r.assumed.some(a => /duration/.test(a)) && r.assumed.some(a => /start date/.test(a))); assert.deepEqual(r.missing, []);
});
test('reads the embedded Next.js data object', () => {
  const nd = { props: { pageProps: { opportunity: { title: 'Software Developer Intern', description: 'Build web features with Python and Django. <b>SQL</b> required.', applications_close_date: '2027-02-10', earliest_start_date: '2027-03-01', duration: 6, skills: [{ option: 'Python' }, { option: 'SQL' }], backgrounds: [{ name: 'Computer Science' }], languages: [{ name: 'English' }], role_info: { city: 'Berlin' }, host_lc: { country: 'Germany' } } } } };
  const r = aiesec.analyze({ html: page(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nd)}</script>`, '<div>x</div>'), url: 'https://aiesec.org/opportunity/global-talent/2', product: 'GTe' });
  assert.deepEqual([r.fields.title, r.fields.country, r.fields.city, r.fields.duration_months, r.fields.start_date, r.fields.deadline], ['Software Developer Intern', 'Germany', 'Berlin', 6, '2027-03-01', '2027-02-10']);
  assert.ok(/Python/.test(r.fields.skills) && /SQL/.test(r.fields.skills)); assert.deepEqual(r.assumed, []);
});
test('falls back to visible text and meta tags; flags guesses', () => {
  const html = page('<meta property="og:title" content="Primary School Teacher | AIESEC"><meta property="og:description" content="Teach English to children.">', '<main><h1>Primary School Teacher</h1><p>Location: Jakarta</p><p>Duration: 12 weeks</p><h2>Requirements</h2><p>Lesson planning, classroom management and good spoken English.</p><p>Deadline: 2027-04-01</p><h2>Benefits</h2><p>Meals</p></main>');
  const r = aiesec.analyze({ html, url: 'https://aiesec.org/opportunity/global-teacher/3', product: 'GTa' });
  assert.equal(r.fields.title, 'Primary School Teacher'); assert.equal(r.fields.country, 'Jakarta'); assert.equal(r.fields.duration_months, 2.8); assert.equal(r.fields.deadline, '2027-04-01'); assert.match(r.fields.description, /Requirements: Lesson planning/); assert.ok(!/Meals/.test(r.fields.description.split('Requirements:')[1] || ''));
  const g = aiesec.analyze({ text: 'Global Teacher\nEnglish Teacher in Sri Lanka\nTeach spoken English to students.', url: 'https://aiesec.org/opportunity/global-teacher/4', product: 'GTa' }); assert.equal(g.fields.country, 'Sri Lanka'); assert.ok(g.warnings.some(w => /guessed/.test(w)));
  const none = aiesec.analyze({ text: 'Some text with nothing useful in it at all, really nothing useful here.', url: 'u', product: null }); assert.ok(none.missing.includes('product') && none.missing.includes('country'));
});
test('preview: unreachable page asks for pasted text; pasted text works', async () => {
  const r = await aiesec.preview({ url: 'https://aiesec.org/opportunity/global-teacher/1332209' }); // the test sandbox has no internet, so this is the "blocked" path; with internet it may succeed
  if (!r.ok) { assert.equal(r.needText, true); assert.equal(r.product, 'GTa'); }
  const t = await aiesec.preview({ url: 'https://aiesec.org/opportunity/global-teacher/1332209', text: 'English Teacher\nAcademy of Life Skills\nTeach practical spoken English to students aged 12 to 20 in a rural area using role-plays and group discussions.\nRequirements: good spoken English, a friendly personality.\nLocation: Sri Lanka' });
  assert.equal(t.ok, true); assert.equal(t.fields.product, 'GTa'); assert.equal(t.fields.country, 'Sri Lanka'); assert.equal(t.source, 'pasted text');
});
