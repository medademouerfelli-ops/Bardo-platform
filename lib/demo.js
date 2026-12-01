'use strict';
// Demo data for testing every part of the platform. Loaded and removed from the dashboard (Automations page).
// Everything it creates is tagged so "Remove demo data" never touches real applicants:
//   applicants @demo.example.org, opportunities with link ending #demo, LC members @demo.lc.example.org,
//   and the ids of its activities / events are remembered in the settings table.
// It never sends email and never pushes to Google Calendar.
const crypto = require('crypto');
const db = require('./db'), match = require('./match');
const { HttpError } = require('./core');
const H = 3600e3, DAY = 24 * H, r = n => Math.floor(Math.random() * n), pick = a => a[r(a.length)];
const iso = ms => new Date(ms).toISOString().slice(0, 10);

const FIRST = ['Yassine', 'Ines', 'Mohamed', 'Rania', 'Aymen', 'Sarra', 'Oussama', 'Mariem', 'Khalil', 'Nour', 'Hamza', 'Eya', 'Skander', 'Lina', 'Wassim', 'Fatma', 'Amine', 'Syrine', 'Bilel', 'Dorra', 'Anis', 'Hiba', 'Rami', 'Cyrine'];
const LAST = ['Ben Ali', 'Trabelsi', 'Gharbi', 'Jebali', 'Mansouri', 'Chaouch', 'Bouazizi', 'Hamdi', 'Karray', 'Sassi', 'Khelifi', 'Mejri', 'Zouari', 'Baccouche', 'Ayari', 'Dridi'];
const UNIS = ['ENIT', 'ISG Tunis', 'ESPRIT', 'INSAT', 'FSEG Tunis', 'ESSECT', 'IHEC Carthage', 'ENSI'];
const PROFILES = [
  { interest: 'Professional Internship', field: 'Software engineering', cv: 'Software engineering student. Skills: Python, Django, SQL, JavaScript, React, web development, Git. English and French. Final year project: e-commerce platform.' },
  { interest: 'Professional Internship', field: 'Marketing and communication', cv: 'Marketing student. Experience in social media management, content creation, Canva, SEO, email marketing and digital marketing for a student club. English, French, Arabic.' },
  { interest: 'Professional Internship', field: 'Finance and accounting', cv: 'Finance student. Skills: accounting, Excel, financial analysis, budgeting, audit internship. French and English.' },
  { interest: 'Professional Internship', field: 'Data science', cv: 'Data science student. Python, pandas, SQL, Power BI, machine learning, statistics, data visualization. English.' },
  { interest: 'Teaching Internship', field: 'English literature', cv: 'English literature student. Tutoring experience, lesson planning, teaching English to children, public speaking. Arabic, French, English.' },
  { interest: 'Teaching Internship', field: 'Applied languages', cv: 'Applied languages student. Teaching assistant, curriculum design, French and English teaching, classroom management.' },
  { interest: 'Volunteering Internship', field: 'Environmental science', cv: 'Environmental science student. Volunteer in beach clean-ups, project management, event organization, teamwork, leadership of an eco club.' },
  { interest: 'Volunteering Internship', field: 'Business administration', cv: '' },
];
const PROD = { 'Professional Internship': 'GTe', 'Teaching Internship': 'GTa', 'Volunteering Internship': 'GV' };
const REG = ['Europe', 'Asia', 'South America', 'Egypt', 'Other', 'Anywhere'];
const DUR = ['1–3 months', '3–6 months', '6–12 months', 'Flexible'];
const MOT = ['Professional development', 'Gaining international work experience', 'Improving my language skills', 'Discovering new cultures', 'Building an international network', 'Personal growth and independence'];
const REF = ['Instagram / Social Media', 'Instagram / Social Media', 'University Event', 'University Event', 'Friend', 'AIESEC Member', 'Other'];
const KEY = 'demo_ids';

const hasDemo = async () => !!(await db.get("SELECT id FROM eps WHERE email LIKE '%@demo.example.org' LIMIT 1")) || !!(await db.get("SELECT id FROM lc_members WHERE email LIKE '%@demo.lc.example.org' LIMIT 1"));

async function timeline(epId, status, created, verified) {
  const ev = (ts, kind, detail) => db.run('INSERT INTO events(ep_id,ts,kind,detail) VALUES(?,?,?,?)', [epId, ts, kind, detail || null]);
  await ev(created, 'registered');
  if (verified) { await ev(verified, 'verified'); await ev(verified + 1000, 'assigned'); }
  const idx = ['assigned', 'contacted', 'applied', 'interview', 'matched', 'approved', 'realized'].indexOf(status);
  for (let k = 1; k <= idx; k++) await ev((verified || created) + k * 20 * H, 'status', ['assigned', 'contacted', 'applied', 'interview', 'matched', 'approved', 'realized'][k]);
  if (status === 'expired') await ev(created + 48 * H, 'expired');
}

async function load(opts = {}) {
  const big = opts.size === 'large', N = big ? 400 : 70;
  await db.ready();
  if (await hasDemo()) throw new HttpError(409, 'Demo data is already loaded. Remove it first to load a fresh set.');
  const t = Date.now(), ids = { eps: [], opps: [], acts: [], events: [] }, ams = await db.all("SELECT * FROM members WHERE role='am'"), prod = await db.all("SELECT * FROM members WHERE role='product'");
  if (!ams.length || !prod.length) throw new HttpError(409, 'Add your team members first (Teams page): demo applicants are assigned to them.');
  const STAGE_ROLL = ['pending_email', 'pending_email', 'assigned', 'assigned', 'contacted', 'contacted', 'contacted', 'applied', 'applied', 'interview', 'matched', 'approved', 'realized', 'realized', 'rejected'];
  for (let i = 0; i < N; i++) {
    const p = pick(PROFILES), guidedMode = Math.random() < 0.55, am = guidedMode ? pick(ams) : null;
    const age = i < 6 ? r(30) * H : r(30) * DAY + r(20) * H, created = t - age;
    let status = pick(STAGE_ROLL);
    if (age > 3 * DAY && status === 'pending_email') status = Math.random() < 0.6 ? 'expired' : 'pending_email';
    if (age < 2 * DAY && !['pending_email'].includes(status)) status = pick(['assigned', 'contacted']);
    const verified = !['pending_email', 'expired'].includes(status) ? created + (0.2 + Math.random() * 18) * H : null;
    const dept = { GV: 'oGV', GTa: 'oGTa', GTe: 'oGTe' }[PROD[p.interest]];
    const mem = verified ? pick(prod.filter(m => m.dept_id === dept)) : null;
    const f = pick(FIRST), l = pick(LAST), referral = guidedMode ? pick(['University Event', 'AIESEC Member']) : pick(REF);
    const regions = Math.random() < 0.2 ? ['Anywhere'] : [...new Set([pick(REG.slice(0, 5)), pick(REG.slice(0, 5))])];
    const epId = await db.insert(`INSERT INTO eps(ref,first_name,last_name,email,phone,university,field,year_of_study,interest,product,regions,start_date,duration,motivation,event_interest,join_interest,referral,member_name,understood,rating,
      capture_mode,am_id,campaign,cv_text,skills,cv_at,email_check,status,verify_expires,dept_id,member_id,consent,aiesec_account,created_at,verified_at,assigned_at,updated_at) VALUES(${Array(37).fill('?').join(',')})`,
    ['EP-2026-' + crypto.randomBytes(3).toString('hex').toUpperCase(), f, l, `${f}.${l}${i}@demo.example.org`.toLowerCase().replace(/\s/g, ''), '+2162' + (1000000 + r(8999999)), pick(UNIS), p.field, pick(['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year', 'Graduation Year / Graduate']),
      p.interest, PROD[p.interest], regions.join(','), iso(t + (10 + r(150)) * DAY), pick(DUR), pick(MOT), pick(['Yes', 'Yes', 'Maybe', 'No']), pick(['Yes', 'Maybe', 'Maybe', 'No']), referral, am ? am.name : null,
      am ? pick(['Yes', 'Yes', 'Yes', 'Partially', 'No']) : null, am ? 3 + r(3) : null, am ? 'guided' : 'online', am ? am.id : null, am ? pick(['isg-table', 'enit-forum', 'esprit-day']) : pick(['ig-story', 'ig-reel', null]),
      p.cv || null, p.cv ? JSON.stringify(match.extractSkills(p.cv)) : null, p.cv ? created : null, 'ok', status, created + 48 * H, mem ? dept : null, mem ? mem.id : null, 1, verified && Math.random() < 0.5 ? 1 : 0, created, verified, verified ? verified + (0.1 + Math.random() * 6) * H : null, created]);
    ids.eps.push(epId); await timeline(epId, status, created, verified);
  }

  const O = [
    ['Software Developer Intern', 'GTe', 'Germany', 'Berlin', 6, 'Python, Django, SQL, web development, Git', 4], ['Frontend Developer Intern', 'GTe', 'Portugal', 'Lisbon', 4, 'JavaScript, React, UI/UX, web development', 3],
    ['Data Analyst Intern', 'GTe', 'Poland', 'Warsaw', 6, 'Python, SQL, Power BI, data analysis', 2], ['Digital Marketing Intern', 'GTe', 'Egypt', 'Cairo', 3, 'social media, content creation, SEO, digital marketing', 5],
    ['Finance Assistant', 'GTe', 'Turkey', 'Istanbul', 6, 'accounting, Excel, financial analysis', 2], ['Business Development Intern', 'GTe', 'Vietnam', 'Ho Chi Minh City', 6, 'sales, communication, English', 3],
    ['English Teacher', 'GTa', 'Egypt', 'Alexandria', 3, 'teaching English, lesson planning, public speaking', 6], ['French Teaching Assistant', 'GTa', 'Brazil', 'Sao Paulo', 6, 'French, teaching, classroom management', 2],
    ['Primary School English Teacher', 'GTa', 'Indonesia', 'Jakarta', 4, 'English teaching, children, lesson planning', 4], ['Language Tutor', 'GTa', 'Romania', 'Cluj', 3, 'teaching, English, French', 3],
    ['Climate Action Project', 'GV', 'Colombia', 'Bogota', 1.5, 'project management, teamwork, environment', 8], ['Youth Education Project', 'GV', 'Kenya', 'Nairobi', 1.5, 'teaching, teamwork, leadership', 6],
    ['Beach Cleanup & Awareness', 'GV', 'Sri Lanka', 'Colombo', 2, 'event organization, environment, teamwork', 5], ['Women Empowerment Project', 'GV', 'India', 'Pune', 1.5, 'leadership, communication, teamwork', 4],
  ];
  const ins = db.insert.bind(db);
  const PERKS = { GV: ['Accommodation is provided and meals are included. Airport pickup on arrival.', 'Accommodation is provided. Meals are not provided. Insurance is included.', 'No accommodation. Meals are included.'],
    GTa: ['Accommodation is provided by the host. Visa support with an invitation letter. Stipend 200 USD per month. Certificate at the end.', 'Paid position with a monthly allowance. No accommodation. About 20 hours per week.', 'Accommodation is provided. Unpaid.'],
    GTe: ['Paid internship, stipend 400 EUR per month. Visa support and a certificate. 40 hours per week.', 'Paid role. No accommodation. Remote internship, work from home.', 'Unpaid internship. Accommodation is provided.'] };
  let oi = 0;
  for (const [title, product, country, city, months, skills, slots] of big ? [...O, ...O, ...O] : O) {
    ids.opps.push(await ins('INSERT INTO opportunities(title,product,country,city,region,duration_months,start_date,deadline,skills,description,slots,link,status,created_at,notified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [title, product, country, city, match.regionOf(country), months, iso(t + (20 + r(120)) * DAY), iso(t + (3 + r(40)) * DAY), skills, `${title} in ${city}, ${country}. Required skills: ${skills}. ${PERKS[product][oi++ % 3]}`, slots, 'https://aiesec.org/search#demo', 'open', t - r(10) * DAY, t]));
  }
  // Applications: link some verified applicants to opportunities of their product so Matching and the opportunity slots show real numbers.
  const opps = await db.all('SELECT id,product FROM opportunities WHERE id IN (' + ids.opps.join(',') + ')'), eps = await db.all("SELECT id,product,status FROM eps WHERE id IN (" + ids.eps.join(',') + ") AND status IN ('applied','interview','matched','approved','realized')");
  const AS = { applied: 'applied', interview: 'interview', matched: 'accepted', approved: 'approved', realized: 'realized' };
  for (const e of eps) { const o = pick(opps.filter(x => x.product === e.product)); if (o) await db.run('INSERT INTO applications(ep_id,opp_id,status,score,created_at,updated_at) VALUES(?,?,?,?,?,?)', [e.id, o.id, AS[e.status], 55 + r(40), t - r(10) * DAY, t - r(5) * DAY]).catch(() => {}); }

  // TM Corner: LC members, Executive Board activities with attendance, reviews.
  const people = [['Amal Ben Salah', 'TM', 'VP TM', 'active', 1], ['Bilel Trabelsi', 'TM', 'Team leader', 'active', 1], ['Chaima Khelifi', 'TM', 'Team member', 'active', 1], ['Dhia Mejri', 'MKT', 'VP MKT', 'active', 1], ['Eya Zouari', 'MKT', 'Team member', 'at_risk', 0],
    ['Firas Sassi', 'oGV', 'Team leader', 'active', 1], ['Ghada Ayari', 'oGV', 'Team member', 'active', 1], ['Hatem Dridi', 'oGTe', 'VP oGTe', 'active', 1], ['Ines Karray', 'oGTe', 'Team member', 'active', 1], ['Jawher Hamdi', 'oGTa', 'Team member', 'on_leave', 0],
    ['Khouloum Gharbi', 'Finance', 'VP Finance', 'active', 1], ['Larbi Jebali', 'IM', 'Team member', 'active', 0], ['Marwa Chaouch', 'TM', 'Team member', 'active', 0], ['Nizar Bouazizi', 'MKT', 'Team member', 'alumni', 1]];
  if (big) { const T = ['TM', 'MKT', 'oGV', 'oGTe', 'oGTa', 'iGV', 'Finance', 'IM', 'BD', 'PR']; for (let k = 0; k < 30; k++) people.push([`${pick(FIRST)} ${pick(LAST)}`, T[k % T.length], k % 10 === 0 ? 'Team leader' : 'Team member', ['active', 'active', 'active', 'active', 'at_risk', 'on_leave', 'alumni'][r(7)], r(10) < 7 ? 1 : 0]); }
  const ob = ['induction', 'contract', 'account', 'team_intro', 'goals'], mids = [];
  for (const [i, [name, team, title, status, good]] of people.entries()) {
    const joined = t - (good ? 150 + r(200) : 40 + r(30)) * DAY, done = good ? ob : ob.slice(0, r(3));
    mids.push({ id: await db.insert('INSERT INTO lc_members(name,email,phone,team,job_title,status,joined_at,notes,onboarding,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', [name, `${name.split(' ')[0].toLowerCase()}${i}@demo.lc.example.org`, '+2165' + (1000000 + r(8999999)), team, title, status, joined, '', done.join(','), t, t]), good, status });
  }
  const EB = ['LCP Sana', 'VP TM Amal', 'VP Finance Khouloum'], A = [
    ['Welcome day for new members', 'social', -60, 1, 1, 'all', 'done'], ['Leadership workshop: LDQ', 'training', -45, 1, 1, 'all', 'done'], ['Team building weekend', 'team_building', -30, 1, 1, 'all', 'done'], ['General assembly', 'meeting', -21, 1, 1, 'all', 'done'],
    ['University fair: recruitment stand', 'recruitment', -14, 0, 0, 'team', 'done'], ['Beach clean-up', 'community_service', -7, 0, 1, 'all', 'done'], ['Weekly meeting (cancelled, exams)', 'meeting', -3, 0, 0, 'all', 'cancelled'],
    ['Conference: youth and employability', 'conference', 6, 1, 1, 'all', 'planned'], ['Onboarding session for new members', 'training', 10, 1, 0, 'team', 'planned'], ['End of semester party', 'social', 21, 0, 1, 'all', 'planned'],
  ];
  for (const [title, kind, off, mandatory, evening, invite, status] of A) {
    const s = new Date(t + off * DAY); s.setHours(evening ? 18 : 10, 0, 0, 0); const start = s.getTime(), end = start + 3 * H;
    const id = await db.insert('INSERT INTO lc_activities(title,kind,description,starts_at,ends_at,location,mandatory,declared_by,status,outcome,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', [title, kind, 'Demo activity declared by the Executive Board.', start, end, pick(['LC office', 'Hammamet', 'ENIT campus', 'Tunis, Lac 2']), mandatory, pick(EB), status, status === 'done' ? 'Held as planned. Photos shared in the group.' : '', start - 10 * DAY, t]);
    ids.acts.push(id);
    const invited = invite === 'all' ? mids.filter(m => ['active', 'at_risk'].includes(m.status)) : mids.filter(m => m.status === 'active').slice(0, 6);
    for (const m of invited) { const st = status !== 'done' ? 'invited' : m.good ? (Math.random() < 0.9 ? 'attended' : 'absent') : (Math.random() < 0.35 ? 'attended' : 'absent'); await db.run('INSERT INTO lc_attendance(activity_id,member_id,status,updated_at) VALUES(?,?,?,?)', [id, m.id, st, t]); }
    if (status !== 'cancelled') ids.events.push(await db.insert('INSERT INTO calendar_events(title,description,location,kind,starts_at,ends_at,all_day,source,readonly,dirty,deleted,ref_type,ref_id,created_at,updated_at) VALUES(?,?,?,?,?,?,0,?,0,0,0,?,?,?,?)', [title, 'Demo activity', '', 'activity', start, end, 'demo', 'activity', id, t, t]));
    if (status !== 'cancelled') await db.run('UPDATE lc_activities SET cal_event_id=? WHERE id=?', [ids.events[ids.events.length - 1], id]);
  }
  for (const [title, kind, off, hrs, all] of [['Executive Board meeting', 'meeting', 2, 19, 0], ['Recruitment campaign week', 'campaign', 4, 0, 1], ['Partner call with a company', 'event', 8, 11, 0], ['Report to the national office', 'deadline', 12, 0, 1]]) {
    const d = new Date(t + off * DAY); const s = all ? Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) : d.setHours(hrs, 0, 0, 0);
    ids.events.push(await db.insert('INSERT INTO calendar_events(title,description,location,kind,starts_at,ends_at,all_day,source,readonly,dirty,deleted,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,0,0,?,?)', [title, 'Demo event', '', kind, s, all ? s + (title.startsWith('Recruitment') ? 5 : 1) * DAY : s + H, all, 'demo', t, t]));
  }
  for (const m of mids.filter(x => x.good).slice(0, big ? 25 : 7)) await db.run('INSERT INTO lc_reviews(member_id,reviewed_at,reviewer,empowering,solution,world,aware,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?)', [m.id, t - r(40) * DAY, 'VP TM Amal', 2 + r(4), 2 + r(4), 2 + r(4), 2 + r(4), 'Demo review. Strong on follow-through, next step: lead a small project.', t]);

  await db.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', [KEY, JSON.stringify(ids)]);
  return { applicants: ids.eps.length, opportunities: ids.opps.length, members: mids.length, activities: ids.acts.length };
}

async function clear() {
  await db.ready();
  const row = await db.get('SELECT v FROM settings WHERE k=?', [KEY]), ids = row && row.v ? JSON.parse(row.v) : { eps: [], opps: [], acts: [], events: [] }, list = a => a.length ? a.join(',') : '0';
  const eps = (await db.all("SELECT id FROM eps WHERE email LIKE '%@demo.example.org'")).map(x => x.id), opps = (await db.all("SELECT id FROM opportunities WHERE link LIKE '%#demo'")).map(x => x.id), mem = (await db.all("SELECT id FROM lc_members WHERE email LIKE '%@demo.lc.example.org'")).map(x => x.id);
  await db.run(`DELETE FROM applications WHERE ep_id IN (${list(eps)}) OR opp_id IN (${list(opps)})`); await db.run(`DELETE FROM events WHERE ep_id IN (${list(eps)})`);
  await db.run(`DELETE FROM outbox WHERE ep_id IN (${list(eps)}) OR to_addr LIKE '%@demo.example.org' OR to_addr LIKE '%@demo.lc.example.org'`);
  await db.run(`DELETE FROM eps WHERE id IN (${list(eps)})`); await db.run(`DELETE FROM opportunities WHERE id IN (${list(opps)})`);
  await db.run(`DELETE FROM lc_attendance WHERE activity_id IN (${list(ids.acts)}) OR member_id IN (${list(mem)})`); await db.run(`DELETE FROM lc_reviews WHERE member_id IN (${list(mem)})`);
  await db.run(`DELETE FROM lc_activities WHERE id IN (${list(ids.acts)})`); await db.run(`DELETE FROM lc_members WHERE id IN (${list(mem)})`);
  await db.run(`DELETE FROM calendar_events WHERE id IN (${list(ids.events)}) OR source='demo'`); await db.run('DELETE FROM settings WHERE k=?', [KEY]);
  return { applicants: eps.length, opportunities: opps.length, members: mem.length };
}
module.exports = { load, clear, hasDemo };
