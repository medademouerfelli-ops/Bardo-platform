'use strict';
// Demo data so you can explore the dashboard:  node seed.js   (local only, refuses to run on a database that already has applicants)
const crypto = require('crypto');
const db = require('./lib/db'), match = require('./lib/match');
const H = 3600e3, DAY = 24 * H, t = Date.now();
const r = n => Math.floor(Math.random() * n), pick = a => a[r(a.length)];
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
const PROD = { 'Professional Internship': 'GTa', 'Teaching Internship': 'GTe', 'Volunteering Internship': 'GV' };
const REG = ['Europe', 'Asia', 'South America', 'Egypt', 'Other', 'Anywhere'];
const DUR = ['1–3 months', '3–6 months', '6–12 months', 'Flexible'];
const MOT = ['Professional development', 'Gaining international work experience', 'Improving my language skills', 'Discovering new cultures', 'Building an international network', 'Personal growth and independence'];
const REF = ['Instagram / Social Media', 'Instagram / Social Media', 'University Event', 'University Event', 'Friend', 'AIESEC Member', 'Other'];

(async () => {
  await db.ready();
  if (db.dialect === 'pg' && !process.argv.includes('--force')) { console.log('Refusing to seed a Postgres database. Pass --force if you really want demo data there.'); process.exit(1); }
  if ((await db.get('SELECT id FROM eps LIMIT 1'))) { console.log('Database already has applicants. Delete data/bardo.db to reseed.'); process.exit(0); }
  const ams = await db.all("SELECT * FROM members WHERE role='am'"), prod = await db.all("SELECT * FROM members WHERE role='product'");
  const STAGE_ROLL = ['pending_email', 'pending_email', 'assigned', 'assigned', 'contacted', 'contacted', 'contacted', 'applied', 'applied', 'interview', 'matched', 'approved', 'realized', 'realized', 'rejected'];

  for (let i = 0; i < 70; i++) {
    const p = pick(PROFILES), guidedMode = Math.random() < 0.55, am = guidedMode ? pick(ams) : null;
    const age = i < 6 ? r(30) * H : r(30) * DAY + r(20) * H, created = t - age;
    let status = pick(STAGE_ROLL);
    if (age > 3 * DAY && status === 'pending_email') status = Math.random() < 0.6 ? 'expired' : 'pending_email';
    if (age < 2 * DAY && !['pending_email'].includes(status)) status = pick(['assigned', 'contacted']);
    const verified = !['pending_email', 'expired'].includes(status) ? created + (0.2 + Math.random() * 18) * H : null;
    const dept = { GV: 'oGV', GTe: 'oGTe', GTa: 'oGTa' }[PROD[p.interest]];
    const mem = verified ? pick(prod.filter(m => m.dept_id === dept)) : null;
    const f = pick(FIRST), l = pick(LAST), referral = guidedMode ? pick(['University Event', 'AIESEC Member']) : pick(REF);
    const regions = Math.random() < 0.2 ? ['Anywhere'] : [...new Set([pick(REG.slice(0, 5)), pick(REG.slice(0, 5))])];
    await db.insert(`INSERT INTO eps(ref,first_name,last_name,email,phone,university,field,year_of_study,interest,product,regions,start_date,duration,motivation,event_interest,join_interest,referral,member_name,understood,rating,
      capture_mode,am_id,campaign,cv_text,skills,cv_at,email_check,status,verify_expires,dept_id,member_id,consent,aiesec_account,created_at,verified_at,assigned_at,updated_at) VALUES(${Array(37).fill('?').join(',')})`,
    ['EP-2026-' + crypto.randomBytes(3).toString('hex').toUpperCase(), f, l, `${f}.${l}${i}@example.org`.toLowerCase().replace(/\s/g, ''), '+2162' + (1000000 + r(8999999)), pick(UNIS), p.field, pick(['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year', 'Graduation Year / Graduate']),
      p.interest, PROD[p.interest], regions.join(','), iso(t + (10 + r(150)) * DAY), pick(DUR), pick(MOT), pick(['Yes', 'Yes', 'Maybe', 'No']), pick(['Yes', 'Maybe', 'Maybe', 'No']), referral, am ? am.name : null,
      am ? pick(['Yes', 'Yes', 'Yes', 'Partially', 'No']) : null, am ? 3 + r(3) : null, am ? 'guided' : 'online', am ? am.id : null, am ? pick(['isg-table', 'enit-forum', 'esprit-day']) : pick(['ig-story', 'ig-reel', null]),
      p.cv || null, p.cv ? JSON.stringify(match.extractSkills(p.cv)) : null, p.cv ? created : null, 'ok', status, created + 48 * H, mem ? dept : null, mem ? mem.id : null, 1, verified && Math.random() < 0.5 ? 1 : 0, created, verified, verified ? verified + (0.1 + Math.random() * 6) * H : null, created]);
  }

  const O = [
    ['Software Developer Intern', 'GTa', 'Germany', 'Berlin', 6, 'Python, Django, SQL, web development, Git', 4], ['Frontend Developer Intern', 'GTa', 'Portugal', 'Lisbon', 4, 'JavaScript, React, UI/UX, web development', 3],
    ['Data Analyst Intern', 'GTa', 'Poland', 'Warsaw', 6, 'Python, SQL, Power BI, data analysis', 2], ['Digital Marketing Intern', 'GTa', 'Egypt', 'Cairo', 3, 'social media, content creation, SEO, digital marketing', 5],
    ['Finance Assistant', 'GTa', 'Turkey', 'Istanbul', 6, 'accounting, Excel, financial analysis', 2], ['Business Development Intern', 'GTa', 'Vietnam', 'Ho Chi Minh City', 6, 'sales, communication, English', 3],
    ['English Teacher', 'GTe', 'Egypt', 'Alexandria', 3, 'teaching English, lesson planning, public speaking', 6], ['French Teaching Assistant', 'GTe', 'Brazil', 'Sao Paulo', 6, 'French, teaching, classroom management', 2],
    ['Primary School English Teacher', 'GTe', 'Indonesia', 'Jakarta', 4, 'English teaching, children, lesson planning', 4], ['Language Tutor', 'GTe', 'Romania', 'Cluj', 3, 'teaching, English, French', 3],
    ['Climate Action Project', 'GV', 'Colombia', 'Bogota', 1.5, 'project management, teamwork, environment', 8], ['Youth Education Project', 'GV', 'Kenya', 'Nairobi', 1.5, 'teaching, teamwork, leadership', 6],
    ['Beach Cleanup & Awareness', 'GV', 'Sri Lanka', 'Colombo', 2, 'event organization, environment, teamwork', 5], ['Women Empowerment Project', 'GV', 'India', 'Pune', 1.5, 'leadership, communication, teamwork', 4],
  ];
  const ins = db.insert.bind(db);
  for (const [title, product, country, city, months, skills, slots] of O) {
    await ins('INSERT INTO opportunities(title,product,country,city,region,duration_months,start_date,deadline,skills,description,slots,link,status,created_at,notified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [title, product, country, city, match.regionOf(country), months, iso(t + (20 + r(120)) * DAY), iso(t + (3 + r(40)) * DAY), skills, `${title} in ${city}, ${country}. Required skills: ${skills}.`, slots, 'https://aiesec.org/search', 'open', t - r(10) * DAY, t]);
  }
  console.log(`Seeded 70 demo applicants and ${O.length} opportunities. Emails use example.org.`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
