const test = require('node:test'), assert = require('node:assert');
const m = require('../lib/match');
const cvFr = `Étudiante en génie logiciel. Compétences: Python, Django, SQL, développement web (HTML, CSS, JavaScript, React). Anglais courant, français. Présidente du club Entrepreneuriat. Gestion de projet Scrum.`;
const cvTeach = `Licence en lettres anglaises. TEFL certificate. Tutoring kids, soutien scolaire, summer camp animateur. Public speaking, English and French.`;
const opps = [
  { id: 1, title: 'Web Developer Intern', product: 'GTe', country: 'Portugal', duration_months: 6, start_date: '2027-02-01', skills: 'Python, JavaScript, SQL', description: 'Build web apps for a startup', status: 'open', slots: 2 },
  { id: 2, title: 'English Teacher', product: 'GTa', country: 'Vietnam', duration_months: 3, start_date: '2027-02-10', skills: 'Teaching, English, Children', description: 'Teach english to kids in primary school', status: 'open', slots: 3 },
  { id: 3, title: 'Marketing Intern', product: 'GTe', country: 'Egypt', duration_months: 3, start_date: '2026-01-01', skills: 'Digital marketing, SEO', description: 'Social media campaigns', status: 'open', slots: 1 },
  { id: 4, title: 'Old role', product: 'GTe', country: 'Italy', duration_months: 6, start_date: '2026-03-01', deadline: '2026-01-01', skills: 'Python', status: 'open', slots: 1 },
];
const epDev = { text: cvFr, field: 'Software engineering', product: 'GTe', regions: ['Europe'], duration: '6–12 months', start_date: '2027-01-15', motivation: 'Professional development' };

test('extracts bilingual skills and avoids "j\'ai" false positive for AI', () => {
  const s = m.extractSkills(cvFr); for (const k of ['Python', 'Web development', 'SQL & databases', 'Project management', 'English', 'French', 'Entrepreneurship']) assert.ok(s[k], k);
  assert.ok(!m.extractSkills("j'ai travaillé chez une banque")['Machine learning / AI']);
});
test('regions', () => { assert.equal(m.regionOf('Portugal'), 'Europe'); assert.equal(m.regionOf('Egypt'), 'Egypt'); assert.equal(m.regionOf('Colombia'), 'South America'); assert.equal(m.regionOf('Kenya'), 'Other'); assert.equal(m.regionOf('Vietnam'), 'Asia'); });
test('CV → opportunities: developer ranks web role first, excludes other product and closed', () => {
  const r = m.rankOpps(epDev, opps, { today: Date.parse('2026-11-27') });
  assert.equal(r[0].opp.id, 1); assert.ok(r[0].score >= 75, 'score ' + r[0].score);
  assert.ok(!r.some(x => x.opp.id === 2), 'GTa hidden'); assert.ok(!r.some(x => x.opp.id === 4), 'deadline passed hidden');
  assert.ok(r[0].matched.includes('Python'));
});
test('opportunity → CVs: teacher ranks above developer for teaching role', () => {
  const eps = [{ id: 'dev', ...epDev, product: 'GTa', regions: ['Asia'] }, { id: 'teach', text: cvTeach, field: 'English literature', product: 'GTa', regions: ['Asia'], duration: '3–6 months', start_date: '2027-01-20', motivation: 'Improving my language skills' }];
  const r = m.rankEps(opps[1], eps);
  assert.equal(r[0].ep.id, 'teach'); assert.ok(r[0].score > r[1].score + 20, JSON.stringify(r.map(x => x.score)));
});
test('wrong region and bad timing lower the score and explain why', () => {
  const far = { ...epDev, regions: ['South America'], start_date: '2027-09-01' };
  const a = m.score(epDev, opps[0]), b = m.score(far, opps[0]);
  assert.ok(a.score > b.score + 20); assert.ok(b.reasons.some(x => x.k === 'destination' && x.ok === false)); assert.ok(b.reasons.some(x => x.k === 'timing' && x.ok !== true));
});
test('no CV is flagged and scored lower than strong CV', () => {
  const none = m.score({ ...epDev, text: '' }, opps[0]); assert.equal(none.hasCv, false);
  assert.ok(m.score(epDev, opps[0]).score > none.score);
});
test('Anywhere matches every region', () => assert.ok(m.score({ ...epDev, regions: ['Anywhere'] }, opps[2]).reasons.find(r => r.k === 'destination').ok));
