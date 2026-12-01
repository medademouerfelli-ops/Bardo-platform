'use strict';
const crypto = require('crypto'), dns = require('dns').promises;
const db = require('./db'), match = require('./match'), { deliver, webhook } = require('./mail');

const H = 3600e3, DAY = 24 * H, now = () => Date.now();
const BASE = () => process.env.BASE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : `http://localhost:${process.env.PORT || 3000}`);
const PFE_LINK = 'https://pfe.book.aiesec.org.tn';
class HttpError extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }

// ---- form vocabulary (mirrors the Tally attraction form) ----
const INTEREST = { 'Professional Internship': 'GTa', 'Teaching Internship': 'GTe', 'Volunteering Internship': 'GV' };
const PRODUCTS = { GV: 'Global Volunteer', GTe: 'Global Teacher', GTa: 'Global Talent (professional)' };
const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year', 'Graduation Year / Graduate'];
const REGIONS = ['Europe', 'Asia', 'South America', 'Egypt', 'Other', 'Anywhere'];
const DURATIONS = ['1–3 months', '3–6 months', '6–12 months', 'Flexible'];
const MOTIVATIONS = ['Professional development', 'Gaining international work experience', 'Improving my language skills', 'Discovering new cultures', 'Building an international network', 'Personal growth and independence'];
const YMN = ['Yes', 'Maybe', 'No'];
const REFERRALS = ['Instagram / Social Media', 'University Event', 'Friend', 'AIESEC Member', 'Other'];
const UNDERSTOOD = ['Yes', 'Partially', 'No'];
const STAGES = ['pending_email', 'assigned', 'contacted', 'applied', 'interview', 'matched', 'approved', 'realized'];
const STATUSES = [...STAGES, 'rejected', 'expired'];
const ACTIVE = ['assigned', 'contacted', 'applied', 'interview', 'matched', 'approved'];
const UNPLACED = ['assigned', 'contacted', 'applied', 'interview'];
const APP_STATUSES = ['proposed', 'applied', 'interview', 'accepted', 'approved', 'realized', 'rejected', 'withdrawn'];
const APP_TO_EP = { applied: 'applied', interview: 'interview', accepted: 'matched', approved: 'approved', realized: 'realized' };
const FILLING = ['accepted', 'approved', 'realized'];

const DISPOSABLE = new Set(['mailinator.com', '10minutemail.com', 'guerrillamail.com', 'tempmail.com', 'yopmail.com', 'trashmail.com', 'throwawaymail.com', 'sharklasers.com', 'getnada.com', 'dispostable.com', 'maildrop.cc', 'fakeinbox.com']);
const clean = (s, n = 200) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const cleanLong = (s, n = 20000) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const titleCase = s => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const rate = (a, b) => b ? a / b : 0;
const log = (ep_id, kind, detail) => db.run('INSERT INTO events(ep_id,ts,kind,detail) VALUES(?,?,?,?)', [ep_id, now(), kind, detail || null]);
const token = () => crypto.randomBytes(24).toString('hex');
const skillsJson = text => JSON.stringify(match.extractSkills(text || ''));

// ---------- email verification ----------
async function checkEmail(email) {
  if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(email) || email.length > 120) return { ok: false, error: 'Enter a valid email address, like name@university.tn.' };
  const domain = email.split('@')[1];
  if (DISPOSABLE.has(domain)) return { ok: false, error: 'Disposable email addresses are not accepted. Use a personal or university address.' };
  try {
    const mx = await Promise.race([dns.resolveMx(domain), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 2500))]);
    if (!mx || !mx.length) return { ok: false, error: `${domain} cannot receive email. Check the spelling after the @.` };
    return { ok: true, level: 'ok' };
  } catch (e) {
    if (['ENOTFOUND', 'ENODATA'].includes(e.code)) {
      const dnsWorks = await dns.resolveMx('gmail.com').then(r => r.length > 0, () => false); // trust "does not exist" only if DNS demonstrably works
      if (dnsWorks) return { ok: false, error: `${domain} does not exist. Check the spelling after the @.` };
    }
    return { ok: true, level: 'domain_unverified' };
  }
}

function validate(b, am, lenient) {
  const e = {}, one = (v, list) => list.includes(v) ? v : '';
  const d = {
    first_name: titleCase(clean(b.first_name, 60)), last_name: titleCase(clean(b.last_name, 60)), email: clean(b.email, 120).toLowerCase(),
    phone: clean(b.phone, 25).replace(/[^\d+]/g, ''), university: clean(b.university, 120), field: clean(b.field, 100), year_of_study: one(b.year_of_study, YEARS),
    interest: one(b.interest, Object.keys(INTEREST)), regions: [...new Set((Array.isArray(b.regions) ? b.regions : []).filter(r => REGIONS.includes(r)))],
    start_date: clean(b.start_date, 10), duration: one(b.duration, DURATIONS), motivation: one(b.motivation, MOTIVATIONS),
    event_interest: one(b.event_interest, YMN), join_interest: one(b.join_interest, YMN), referral: one(b.referral, REFERRALS),
    mode: b.mode === 'guided' ? 'guided' : 'online', member_name: clean(b.member_name, 80), understood: one(b.understood, UNDERSTOOD), rating: Number.isInteger(+b.rating) && +b.rating >= 1 && +b.rating <= 5 ? +b.rating : null,
    campaign: clean(b.campaign, 40).replace(/[^\w.-]/g, ''), cv_text: cleanLong(b.cv_text), consent: b.consent ? 1 : 0,
  };
  if (/^\d{8}$/.test(d.phone)) d.phone = '+216' + d.phone; if (d.phone.startsWith('00')) d.phone = '+' + d.phone.slice(2);
  if (d.regions.includes('Anywhere')) d.regions = ['Anywhere'];
  if (d.first_name.length < 2) e.first_name = 'Enter your first name.';
  if (d.last_name.length < 2) e.last_name = 'Enter your last name.';
  if (!/^\+?\d{8,15}$/.test(d.phone)) e.phone = 'Enter a phone number with country code, like +216 20 123 456.';
  if (!d.university) e.university = 'Enter your university.';
  if (!d.field) e.field = 'Enter your field of study.';
  if (!d.year_of_study && !lenient) e.year_of_study = 'Select your year of study.';
  if (!d.interest) e.interest = 'Choose the type of opportunity you want.';
  if (!d.regions.length) e.regions = 'Choose at least one destination.';
  const sd = Date.parse(d.start_date);
  if (!d.start_date || isNaN(sd)) e.start_date = 'Select your earliest possible start date.'; else if (sd < now() - 30 * DAY || sd > now() + 3 * 365 * DAY) e.start_date = 'Choose a date within the next 3 years.';
  if (!d.duration) e.duration = 'Choose how long you want to go for.';
  if (!d.motivation) e.motivation = 'Choose your main motivation.';
  if (!d.event_interest) e.event_interest = 'Tell us if you want to attend the event.';
  if (!d.join_interest) e.join_interest = 'Tell us if you want to join the team.';
  if (!d.referral) e.referral = 'Tell us how you heard about AIESEC.';
  // Filled at a university with an AIESEC member (guided) or online: only guided forms name an attraction manager and rate the explanation.
  const guided = !!am || d.mode === 'guided';
  if (am) d.member_name = am.name; else if (guided && d.member_name.length < 2) e.member_name = 'Enter the name of the AIESEC member helping you.';
  if (!guided) { d.member_name = ''; d.understood = ''; d.rating = null; }
  if (guided && !lenient) { if (!d.understood) e.understood = 'Tell us if the explanation was clear.'; if (!d.rating) e.rating = 'Rate your experience from 1 to 5.'; }
  if (!d.consent && !lenient) e.consent = 'Accept the data policy to continue.';
  return { d, e, guided };
}

async function amByCode(code) { return code ? db.get("SELECT * FROM members WHERE role='am' AND active=1 AND code=?", [String(code).toLowerCase().slice(0, 40)]) : null; }
async function publicConfig() { return { ams: (await db.all("SELECT code,name FROM members WHERE role='am' AND active=1 ORDER BY name")), pfe: PFE_LINK }; }

async function insertEp(d, o) {
  const ref = o.ref || 'EP-' + new Date().getFullYear() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase(), tok = o.tok || token();
  const id = await db.insert(`INSERT INTO eps(ref,first_name,last_name,email,phone,university,field,year_of_study,interest,product,regions,start_date,duration,motivation,event_interest,join_interest,referral,member_name,understood,rating,
    capture_mode,am_id,campaign,cv_text,skills,cv_at,email_check,status,verify_token,verify_expires,ip_hash,consent,created_at,updated_at) VALUES(${Array(34).fill('?').join(',')})`,
    [ref, d.first_name, d.last_name, d.email, d.phone, d.university, d.field, d.year_of_study, d.interest, INTEREST[d.interest], d.regions.join(','), d.start_date, d.duration, d.motivation, d.event_interest, d.join_interest, d.referral, d.member_name || null, d.understood || null, d.rating,
      o.guided ? 'guided' : 'online', o.mgr ? o.mgr.id : null, d.campaign || null, d.cv_text || null, d.cv_text ? skillsJson(d.cv_text) : null, d.cv_text ? now() : null, o.mailLevel, 'pending_email', tok, now() + 48 * H, o.ipHash, d.consent, now(), now()]);
  return { id, ref, tok };
}
async function register(b, ip) {
  await db.ready();
  const ipHash = crypto.createHash('sha256').update(String(ip) + (process.env.ADMIN_KEY || 'salt')).digest('hex').slice(0, 16);
  if ((await db.all('SELECT id FROM eps WHERE ip_hash=? AND created_at>?', [ipHash, now() - 10 * 60e3])).length >= 8) throw new HttpError(429, 'Too many applications from this connection. Try again in a few minutes.');
  const am = await amByCode(b.am);
  const { d, e, guided } = validate(b, am);
  const mgr = am || (guided ? await db.get("SELECT * FROM members WHERE role='am' AND active=1 AND LOWER(name)=?", [d.member_name.toLowerCase()]) : null);
  const mail = await checkEmail(d.email); if (!mail.ok) e.email = mail.error;
  if (Object.keys(e).length) throw new HttpError(422, 'Check the highlighted fields.', { errors: e });
  const dup = await db.get('SELECT * FROM eps WHERE email=?', [d.email]);
  if (dup) {
    if (dup.status === 'pending_email' || dup.status === 'expired') {
      const tok = token();
      await db.run("UPDATE eps SET verify_token=?, verify_expires=?, status='pending_email', updated_at=? WHERE id=?", [tok, now() + 48 * H, now(), dup.id]);
      await deliver({ kind: 'verify', to: dup.email, subject: 'Confirm your email to finish your AIESEC application', body: verifyBody(dup.first_name, tok, dup.ref), ep_id: dup.id });
      return { ok: true, ref: dup.ref, resent: true, pfe: PFE_LINK };
    }
    throw new HttpError(409, 'This email already has an application.', { errors: { email: 'This email already has an application. Check your inbox or ask your AIESEC contact.' } });
  }
  const ref = 'EP-' + new Date().getFullYear() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase(), tok = token();
  const { id } = await insertEp(d, { ref, tok, guided, mgr, ipHash, mailLevel: mail.level });
  await log(id, 'registered', `${guided ? 'guided by ' + (mgr ? mgr.name : d.member_name) : 'online'}${d.campaign ? '; campaign ' + d.campaign : ''}; ${d.referral}; email check: ${mail.level}`);
  await deliver({ kind: 'verify', to: d.email, subject: 'Confirm your email to finish your AIESEC application', body: verifyBody(d.first_name, tok, ref), ep_id: id });
  await webhook('new_ep', { summary: `${d.first_name} ${d.last_name} (${INTEREST[d.interest]}) from ${d.university}`, ref, product: INTEREST[d.interest], mode: guided ? 'guided' : 'online' });
  return { ok: true, ref, pfe: PFE_LINK };
}
const verifyBody = (name, tok, ref) => `Hi ${name},\n\nThanks for starting your AIESEC journey. Confirm your email so our team can contact you:\n\n${BASE()}/verify?token=${tok}\n\nThe link works for 48 hours. Your reference is ${ref}.\n\nWhile you wait, explore PFE opportunities: ${PFE_LINK}\n\nAIESEC Bardo`;

async function verify(tok) {
  await db.ready();
  const ep = tok ? await db.get('SELECT * FROM eps WHERE verify_token=?', [String(tok)]) : null;
  if (!ep) return { state: 'invalid' };
  if (ep.status !== 'pending_email') return { state: 'already', ep };
  if (ep.verify_expires < now()) { await db.run("UPDATE eps SET status='expired', updated_at=? WHERE id=?", [now(), ep.id]); return { state: 'expired', ep }; }
  await db.run("UPDATE eps SET verified_at=?, updated_at=? WHERE id=?", [now(), now(), ep.id]); // token kept on purpose: a second click (or a mail scanner opening the link first) must say "already confirmed", not "invalid"
  await log(ep.id, 'email_verified');
  const r = await assign({ ...ep, verified_at: now() });
  return { state: 'ok', ep, member: r.member };
}

// ---------- routing: product -> department -> least-loaded member ----------
async function pickMember(dept_id) {
  const ms = await db.all("SELECT * FROM members WHERE role='product' AND active=1 AND dept_id=?", [dept_id]);
  if (!ms.length) return null;
  const eps = await db.all(`SELECT member_id FROM eps WHERE member_id IS NOT NULL AND status IN (${ACTIVE.map(() => '?').join(',')})`, ACTIVE);
  const load = {}; eps.forEach(x => load[x.member_id] = (load[x.member_id] || 0) + 1);
  return ms.sort((a, b) => ((load[a.id] || 0) / (a.capacity || 1)) - ((load[b.id] || 0) / (b.capacity || 1)) || a.id - b.id)[0];
}
// How new applicants of a department get a manager: 'auto' (least busy member), 'manual' (nobody until you assign), or 'member:<id>' (always that person).
const modeKey = d => 'assign:' + d;
async function assignMode(dept_id) { const r = await db.get('SELECT v FROM settings WHERE k=?', [modeKey(dept_id)]); return (r && r.v) || 'auto'; }
async function chooseManager(dept_id) {
  const mode = await assignMode(dept_id);
  if (mode === 'manual') return null;
  if (mode.startsWith('member:')) { const m = await db.get("SELECT * FROM members WHERE id=? AND role='product' AND active=1", [Number(mode.slice(7))]); if (m) return m; } // that person is paused or gone: fall back to balancing
  return pickMember(dept_id);
}
async function setAssignMode(dept_id, mode) {
  if (!await db.get('SELECT id FROM departments WHERE id=?', [dept_id])) throw new HttpError(404, 'Department not found.');
  mode = String(mode || '');
  if (mode.startsWith('member:')) { if (!await db.get("SELECT id FROM members WHERE id=? AND role='product' AND active=1", [Number(mode.slice(7))])) throw new HttpError(422, 'Choose an active team member.'); }
  else if (!['auto', 'manual'].includes(mode)) throw new HttpError(422, 'Unknown assignment rule.');
  await db.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', [modeKey(dept_id), mode]);
}
async function assign(ep) {
  const dept = await db.get('SELECT * FROM departments WHERE product=?', [ep.product]);
  const m = await chooseManager(dept.id);
  await db.run("UPDATE eps SET status='assigned', dept_id=?, member_id=?, assigned_at=?, updated_at=? WHERE id=?", [dept.id, m ? m.id : null, now(), now(), ep.id]);
  await log(ep.id, 'assigned', `${dept.id}${m ? ' → ' + m.name : ((await assignMode(dept.id)) === 'manual' ? ' (waiting for a manager)' : ' (no active member)')}`);
  const link = `${BASE()}/?ep=${ep.ref}`;
  const to = m ? m.email : dept.email, who = m ? m.name.split(' ')[0] : 'team';
  await deliver({ kind: 'dept_assignment', to, cc: m ? dept.email : null, ep_id: ep.id, subject: `[${dept.id}] New verified EP: ${ep.first_name} ${ep.last_name} (${ep.ref})`,
    body: `Hi ${who},\n\nA verified exchange participant is assigned to you. Contact them within 24 hours.\n\nReference:   ${ep.ref}\nName:        ${ep.first_name} ${ep.last_name}\nEmail:       ${ep.email}\nPhone:       ${ep.phone || '—'}\nProduct:     ${PRODUCTS[ep.product]} (${ep.interest})\nWants:       ${ep.regions.split(',').join(', ')}, ${ep.duration}, from ${ep.start_date}\nUniversity:  ${ep.university} · ${ep.field} · ${ep.year_of_study}\nMotivation:  ${ep.motivation}\nCV on file:  ${ep.cv_text ? 'yes' : 'no, ask for it'}\nCaptured:    ${ep.capture_mode === 'guided' ? 'in person, by ' + (ep.member_name || 'a member') : 'online'} (${ep.referral})\n\nOpen in Bardo: ${link}` });
  await deliver({ kind: 'ep_assigned', to: ep.email, ep_id: ep.id, subject: `Your AIESEC journey: ${m ? m.name.split(' ')[0] : 'our team'} will contact you`,
    body: `Hi ${ep.first_name},\n\nYour email is confirmed and your application (${ep.ref}) is with our ${dept.name} team.\n${m ? m.name : 'A team member'} will contact you within 24 hours.\n\nExplore PFE opportunities in the meantime: ${PFE_LINK}\n\nAIESEC Bardo` });
  if (ep.am_id) { const am = await db.get('SELECT * FROM members WHERE id=?', [ep.am_id]); if (am) await deliver({ kind: 'am_confirmed', to: am.email, ep_id: ep.id, subject: `${ep.first_name} ${ep.last_name} confirmed their email`, body: `Hi ${am.name.split(' ')[0]},\n\nThe student you guided (${ep.first_name} ${ep.last_name}, ${ep.university}) confirmed their email and was routed to ${dept.id}.` }); }
  return { dept, member: m };
}

// ---------- applicants ----------
const EP_LIST = `SELECT e.id,e.ref,e.first_name,e.last_name,e.email,e.phone,e.university,e.field,e.year_of_study,e.interest,e.product,e.regions,e.start_date,e.duration,e.motivation,e.event_interest,e.join_interest,e.referral,e.member_name,e.understood,e.rating,
  e.capture_mode,e.am_id,e.campaign,LENGTH(e.cv_text) cv_len,e.aiesec_account,e.email_check,e.status,e.dept_id,e.member_id,e.created_at,e.verified_at,e.assigned_at,e.updated_at, m.name owner_name, a.name am_name
  FROM eps e LEFT JOIN members m ON m.id=e.member_id LEFT JOIN members a ON a.id=e.am_id`;
const listEps = () => db.all(EP_LIST + ' ORDER BY e.created_at DESC LIMIT 2000');
async function getEp(id) {
  const ep = await db.get('SELECT * FROM eps WHERE id=?', [id]); if (!ep) throw new HttpError(404, 'Applicant not found.');
  delete ep.verify_token; delete ep.ip_hash; delete ep.skills; ep.skills = match.extractSkills((ep.cv_text || '') + ' ' + (ep.field || ''));
  const events = await db.all('SELECT * FROM events WHERE ep_id=? ORDER BY ts DESC', [id]);
  const apps = await db.all('SELECT a.*, o.title, o.country, o.product opp_product FROM applications a JOIN opportunities o ON o.id=a.opp_id WHERE a.ep_id=? ORDER BY a.created_at DESC', [id]);
  return { ep, events, apps };
}
async function setStatus(id, status) {
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Unknown status.');
  const ep = await db.get('SELECT status FROM eps WHERE id=?', [id]); if (!ep) throw new HttpError(404, 'Applicant not found.');
  await db.run('UPDATE eps SET status=?, updated_at=? WHERE id=?', [status, now(), id]); await log(id, 'status', `${ep.status} → ${status}`);
}
async function reassign(id, member_id) {
  const m = await db.get("SELECT * FROM members WHERE id=? AND role='product'", [member_id]), ep = await db.get('SELECT * FROM eps WHERE id=?', [id]); if (!m || !ep) throw new HttpError(404, 'Not found.');
  await db.run('UPDATE eps SET member_id=?, dept_id=?, assigned_at=?, updated_at=? WHERE id=?', [m.id, m.dept_id, now(), now(), id]); await log(id, 'reassigned', '→ ' + m.name);
  await deliver({ kind: 'dept_assignment', to: m.email, ep_id: id, subject: `[${m.dept_id}] EP reassigned to you: ${ep.first_name} ${ep.last_name} (${ep.ref})`, body: `Open in Bardo: ${BASE()}/?ep=${ep.ref}\nEmail: ${ep.email}\nPhone: ${ep.phone || '—'}` });
}
async function resend(id) {
  const ep = await db.get('SELECT * FROM eps WHERE id=?', [id]); if (!ep || ep.status !== 'pending_email') throw new HttpError(400, 'Only unconfirmed applicants can be resent.');
  const tok = token(); await db.run('UPDATE eps SET verify_token=?, verify_expires=? WHERE id=?', [tok, now() + 48 * H, id]);
  await deliver({ kind: 'verify', to: ep.email, ep_id: id, subject: 'Reminder: confirm your email to finish your AIESEC application', body: verifyBody(ep.first_name, tok, ep.ref) }); await log(id, 'resent');
}
async function setCv(id, text) {
  text = cleanLong(text); if (text.length < 40) throw new HttpError(400, 'The CV text is too short. Paste or upload the full CV.');
  await db.run('UPDATE eps SET cv_text=?, skills=?, cv_at=?, updated_at=? WHERE id=?', [text, skillsJson(text), now(), now(), id]); await log(id, 'cv_added', `${Object.keys(match.extractSkills(text)).length} skills detected`);
}
async function setAccount(id, v) { await db.run('UPDATE eps SET aiesec_account=?, updated_at=? WHERE id=?', [v ? 1 : 0, now(), id]); await log(id, 'account', v ? 'AIESEC.org account created' : 'account flag cleared'); }

// ---------- applicants added by the team (a table at a university, a paper form, a spreadsheet) ----------
const looseOne = (list, v) => { v = String(v || '').trim().toLowerCase(); if (!v) return ''; return list.find(x => x.toLowerCase() === v) || list.find(x => x.toLowerCase().startsWith(v)) || list.find(x => v.length > 2 && x.toLowerCase().includes(v)) || ''; };
function normalizeApplicant(r) {
  const interestOf = v => { v = String(v || '').trim(); const byCode = Object.entries(INTEREST).find(([, c]) => c.toLowerCase() === v.toLowerCase()); return byCode ? byCode[0] : looseOne(Object.keys(INTEREST), v) || (/teach/i.test(v) ? 'Teaching Internship' : /volunt/i.test(v) ? 'Volunteering Internship' : /(prof|talent|intern)/i.test(v) ? 'Professional Internship' : ''); };
  const regs = (Array.isArray(r.regions) ? r.regions : String(r.regions || '').split(/[;|,]/)).map(x => looseOne(REGIONS, x)).filter(Boolean);
  const guided = /^(guided|university|yes|true|1)/i.test(String(r.mode || r.guided || '')) || !!r.member_name;
  return { ...r, first_name: r.first_name, last_name: r.last_name, interest: interestOf(r.interest || r.product), regions: regs.length ? regs : ['Anywhere'], year_of_study: looseOne(YEARS, r.year_of_study) || '', duration: looseOne(DURATIONS, r.duration) || 'Flexible',
    motivation: looseOne(MOTIVATIONS, r.motivation) || MOTIVATIONS[0], event_interest: looseOne(YMN, r.event_interest) || 'Maybe', join_interest: looseOne(YMN, r.join_interest) || 'Maybe', referral: looseOne(REFERRALS, r.referral) || (guided ? 'University Event' : 'Other'),
    start_date: String(r.start_date || '').trim() || new Date(now() + 45 * DAY).toISOString().slice(0, 10), mode: guided ? 'guided' : 'online', consent: true, cv_text: r.cv_text || r.cv || '' };
}
async function addApplicant(b) {
  await db.ready();
  const { d, e, guided } = validate(normalizeApplicant(b), null, true);
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) e.email = 'Enter a valid email address.';
  if (Object.keys(e).length) throw new HttpError(422, 'Check the highlighted fields.', { errors: e });
  if (await db.get('SELECT id FROM eps WHERE email=?', [d.email])) throw new HttpError(409, 'This email already has an application.', { errors: { email: 'This email already has an application.' } });
  const mgr = guided ? await db.get("SELECT * FROM members WHERE role='am' AND LOWER(name)=?", [d.member_name.toLowerCase()]) : null;
  const { id, ref } = await insertEp(d, { guided, mgr, ipHash: 'team', mailLevel: 'manual' });
  await log(id, 'registered', `added by the team${guided ? ' (university' + (d.member_name ? ', ' + d.member_name : '') + ')' : ''}; ${d.referral}`);
  await db.run('UPDATE eps SET verified_at=?, updated_at=? WHERE id=?', [now(), now(), id]); await log(id, 'email_verified', 'confirmed by the team, no email sent to the applicant');
  const r = await assign({ ...(await db.get('SELECT * FROM eps WHERE id=?', [id])) });
  return { id, ref, manager: r.member ? r.member.name : null };
}
async function importApplicants(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'No rows to import.');
  const out = { added: 0, errors: [] };
  for (const [i, r] of rows.slice(0, 300).entries()) { try { await addApplicant(r); out.added++; } catch (e) { if (!(e instanceof HttpError)) throw e; out.errors.push(`Row ${i + 1}${r.email ? ' (' + r.email + ')' : ''}: ${e.extra && e.extra.errors ? Object.values(e.extra.errors)[0] : e.message}`); } }
  return out;
}

// ---------- opportunities ----------
async function loadOpps(where = '', params = []) {
  const rows = await db.all('SELECT * FROM opportunities' + where + ' ORDER BY created_at DESC', params);
  const apps = await db.all('SELECT opp_id,status FROM applications'), det = new Map((await db.all('SELECT opp_id,data FROM opp_details')).map(d => [d.opp_id, d.data]));
  return rows.map(o => { const mine = apps.filter(a => a.opp_id === o.id), filled = mine.filter(a => FILLING.includes(a.status)).length;
    let details; try { details = det.has(o.id) ? { ...match.cleanDetails(JSON.parse(det.get(o.id))), auto: false } : null; } catch { details = null; }
    if (!details) details = { ...match.extractDetails(`${o.title}\n${o.description || ''}\n${o.skills || ''}`), auto: true };
    return { ...o, details, filled, slots_left: Math.max(0, o.slots - filled), proposed: mine.filter(a => a.status !== 'withdrawn' && a.status !== 'rejected').length }; });
}
const listOpps = () => loadOpps();
function oppFromBody(b) {
  const e = {}, o = { title: clean(b.title, 120), product: clean(b.product, 4), country: clean(b.country, 60), city: clean(b.city, 60), duration_months: Number(b.duration_months), start_date: clean(b.start_date, 10), deadline: clean(b.deadline, 10) || null,
    skills: clean(b.skills, 300), description: cleanLong(b.description, 3000), slots: Math.max(1, parseInt(b.slots) || 1), link: clean(b.link, 300) };
  if (o.title.length < 3) e.title = 'Enter a title.'; if (!PRODUCTS[o.product]) e.product = 'Choose GV, GTe or GTa.'; if (!o.country) e.country = 'Enter a country.';
  if (!(o.duration_months > 0 && o.duration_months <= 24)) e.duration_months = 'Enter the duration in months, like 1.5 or 6.';
  if (isNaN(Date.parse(o.start_date))) e.start_date = 'Enter a start date (YYYY-MM-DD).'; if (o.deadline && isNaN(Date.parse(o.deadline))) e.deadline = 'Enter a deadline (YYYY-MM-DD).';
  if (o.link && !/^https?:\/\//i.test(o.link)) e.link = 'The link must start with http:// or https://.';
  o.region = match.regionOf(o.country);
  o.details = b.details && typeof b.details === 'object' ? match.cleanDetails(b.details) : null; return { o, e };
}
async function insertOpp(o) { const id = await insertOppRow(o); const d = o.details || match.extractDetails(`${o.title}\n${o.description || ''}\n${o.skills || ''}`); await db.run('INSERT INTO opp_details(opp_id,data) VALUES(?,?)', [id, JSON.stringify(d)]); return id; }
async function insertOppRow(o) { return db.insert('INSERT INTO opportunities(title,product,country,city,region,duration_months,start_date,deadline,skills,description,slots,link,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [o.title, o.product, o.country, o.city, o.region, o.duration_months, o.start_date, o.deadline, o.skills, o.description, o.slots, o.link || null, 'open', now()]); }
async function createOpp(b) { const { o, e } = oppFromBody(b); if (Object.keys(e).length) throw new HttpError(422, 'Check the highlighted fields.', { errors: e }); const id = await insertOpp(o); if (b.notify !== false) await notifyOpp(id).catch(() => {}); return { id }; }
async function oppByLink(url) { const r = url && await db.get('SELECT id FROM opportunities WHERE link=?', [url]); return r ? r.id : null; }
async function importOpps(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'No rows to import.');
  const out = { added: 0, errors: [] };
  for (const [i, r] of rows.slice(0, 200).entries()) { const { o, e } = oppFromBody(r); if (Object.keys(e).length) out.errors.push(`Row ${i + 1}: ${Object.values(e)[0]}`); else if (await db.get('SELECT id FROM opportunities WHERE LOWER(title)=? AND LOWER(country)=? AND start_date=?', [o.title.toLowerCase(), o.country.toLowerCase(), o.start_date])) out.errors.push(`Row ${i + 1}: "${o.title}" in ${o.country} starting ${o.start_date} already exists, skipped.`); else { await insertOpp(o); out.added++; } }
  return out;
}
async function updateOpp(id, b) {
  const sets = [], p = [];
  if (['open', 'closed'].includes(b.status)) { sets.push('status=?'); p.push(b.status); }
  if (b.slots !== undefined) { sets.push('slots=?'); p.push(Math.max(1, parseInt(b.slots) || 1)); }
  if (b.deadline !== undefined) { sets.push('deadline=?'); p.push(clean(b.deadline, 10) || null); }
  if (b.details && typeof b.details === 'object') { await db.run('DELETE FROM opp_details WHERE opp_id=?', [id]); await db.run('INSERT INTO opp_details(opp_id,data) VALUES(?,?)', [id, JSON.stringify(match.cleanDetails(b.details))]); if (!sets.length) return; }
  if (!sets.length) throw new HttpError(400, 'Nothing to update.'); await db.run(`UPDATE opportunities SET ${sets.join(',')} WHERE id=?`, [...p, id]);
}
async function deleteOpp(id) { await db.run('DELETE FROM applications WHERE opp_id=?', [id]); await db.run('DELETE FROM opp_details WHERE opp_id=?', [id]); await db.run('DELETE FROM opportunities WHERE id=?', [id]); }

// ---------- matching ----------
const epForMatch = r => ({ id: r.id, ref: r.ref, name: `${r.first_name} ${r.last_name}`, email: r.email, status: r.status, university: r.university, text: r.cv_text || '', field: r.field, product: r.product, regions: (r.regions || '').split(',').filter(Boolean), duration: r.duration, start_date: r.start_date, motivation: r.motivation });
const slimEp = x => ({ ep_id: x.ep.id, ref: x.ep.ref, name: x.ep.name, email: x.ep.email, status: x.ep.status, university: x.ep.university, product: x.ep.product, score: x.score, tier: x.tier, reasons: x.reasons, matched: x.matched, missing: x.missing, hasCv: x.hasCv, inferred: x.inferred });
async function candidatesFor(opp, { scope = 'active', anyProduct = false, minScore = 0 } = {}) {
  const sts = scope === 'all' ? ['pending_email', ...UNPLACED] : UNPLACED;
  const eps = (await db.all(`SELECT * FROM eps WHERE status IN (${sts.map(() => '?').join(',')})`, sts)).map(epForMatch);
  return match.rankEps(opp, eps, { anyProduct, minScore });
}
async function matchOpp(oppId, opts) {
  const [opp] = await loadOpps(' WHERE id=?', [oppId]); if (!opp) throw new HttpError(404, 'Opportunity not found.');
  const prop = new Set((await db.all('SELECT ep_id FROM applications WHERE opp_id=?', [oppId])).map(a => a.ep_id));
  const min = opts && opts.min !== undefined && opts.min !== '' ? Math.max(0, Math.min(100, Number(opts.min) || 0)) : 60, all = await candidatesFor(opp, { ...opts, minScore: 0 }), ranked = all.filter(x => x.score >= min);
  return { opp, min, hidden: all.length - ranked.length, results: ranked.slice(0, 60).map(x => ({ ...slimEp(x), proposed: prop.has(x.ep.id) })), total: ranked.length, skills: match.requirements(opp) };
}
const slimOpp = x => ({ opp_id: x.opp.id, title: x.opp.title, product: x.opp.product, country: x.opp.country, city: x.opp.city, duration_months: x.opp.duration_months, start_date: x.opp.start_date, deadline: x.opp.deadline, link: x.opp.link, slots_left: x.opp.slots_left, details: x.opp.details, score: x.score, tier: x.tier, reasons: x.reasons, matched: x.matched, missing: x.missing, hasCv: x.hasCv, inferred: x.inferred });
const listOf = (a, allowed) => (Array.isArray(a) ? a : []).map(x => String(x).trim()).filter(x => x && (!allowed || allowed.includes(x))).slice(0, 12);
function cleanFilters(f) {
  f = f && typeof f === 'object' ? f : {}; const num = v => { const n = Number(v); return n > 0 ? n : 0; }, dt = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
  const out = { products: listOf(f.products, Object.keys(PRODUCTS)), regions: listOf(f.regions, REGIONS), countries: listOf(f.countries), months_min: num(f.months_min), months_max: num(f.months_max), start_from: dt(f.start_from), start_to: dt(f.start_to),
    languages: listOf(f.languages, match.LANG_LIST), backgrounds: listOf(f.backgrounds, match.BACKGROUNDS), must: listOf(f.must, Object.keys(match.LOGISTIC_LABELS)), seasons: listOf(f.seasons, match.SEASONS), min_score: f.min_score === undefined || f.min_score === '' ? 60 : Math.max(0, Math.min(100, Math.round(Number(f.min_score)) || 0)), unknown: f.unknown === 'drop' ? 'drop' : 'keep', open_slots: !!f.open_slots, deadline_days: num(f.deadline_days), query: clean(f.query, 80) };
  out.active = !!(out.products.length || out.regions.length || out.countries.length || out.months_min || out.months_max || out.start_from || out.start_to || out.languages.length || out.backgrounds.length || out.seasons.length || out.must.length || out.open_slots || out.deadline_days || out.query);
  return out;
}
async function matchProfile(p, opts = {}) {
  const prof = { text: cleanLong(p.text), field: clean(p.field, 100), product: PRODUCTS[p.product] ? p.product : '', regions: (Array.isArray(p.regions) ? p.regions : []).filter(r => REGIONS.includes(r)), duration: DURATIONS.includes(p.duration) ? p.duration : '', start_date: clean(p.start_date, 10), motivation: MOTIVATIONS.includes(p.motivation) ? p.motivation : '' };
  if (prof.text.length < 40 && !prof.field) throw new HttpError(400, 'Paste the CV text or enter a field of study first.');
  const opps = await loadOpps(" WHERE status='open'");
  const filters = cleanFilters(p.filters), all = match.rankOpps(prof, opps, { ...opts, filters: filters.active ? filters : null, minScore: filters.min_score });
  return { skills: match.extractSkills(prof.text + ' ' + prof.field), backgrounds: match.backgroundsIn(prof.field + ' ' + prof.field + ' ' + prof.text.slice(0, 1500)), filtered: filters.active, hidden: match.rankOpps(prof, opps, opts).length - all.length, min: filters.min_score, results: all.slice(0, 40).map(slimOpp) };
}
async function matchEp(epId, opts = {}) {
  const r = await db.get('SELECT * FROM eps WHERE id=?', [epId]); if (!r) throw new HttpError(404, 'Applicant not found.');
  const filters = cleanFilters(opts.filters), opps = await loadOpps(" WHERE status='open'"), done = new Map((await db.all('SELECT opp_id,status FROM applications WHERE ep_id=?', [epId])).map(a => [a.opp_id, a.status]));
  const ep = epForMatch(r), all = match.rankOpps(ep, opps, { ...opts, filters: filters.active ? filters : null, minScore: filters.min_score });
  return { filtered: filters.active, hidden: match.rankOpps(ep, opps, opts).length - all.length, min: filters.min_score, results: all.slice(0, 20).map(x => ({ ...slimOpp(x), proposed: done.get(x.opp.id) || null })) };
}
async function propose(ep_id, opp_id, score) {
  const ep = await db.get('SELECT * FROM eps WHERE id=?', [ep_id]), opp = await db.get('SELECT * FROM opportunities WHERE id=?', [opp_id]); if (!ep || !opp) throw new HttpError(404, 'Not found.');
  const had = await db.get('SELECT id FROM applications WHERE ep_id=? AND opp_id=?', [ep_id, opp_id]); if (had) return { id: had.id, already: true };
  const id = await db.insert('INSERT INTO applications(ep_id,opp_id,status,score,created_at,updated_at) VALUES(?,?,?,?,?,?)', [ep_id, opp_id, 'proposed', Math.round(+score) || null, now(), now()]);
  await log(ep_id, 'proposed', `${opp.title} (${opp.country})`);
  if (ep.status === 'pending_email') return { id };
  await deliver({ kind: 'proposal', to: ep.email, ep_id, subject: `An AIESEC opportunity for you: ${opp.title} in ${opp.country}`, body: `Hi ${ep.first_name},\n\nBased on your profile, we think this could suit you:\n\n${opp.title}\n${opp.city ? opp.city + ', ' : ''}${opp.country} · ${opp.duration_months} months · starts ${opp.start_date}${opp.deadline ? '\nApply before ' + opp.deadline : ''}\n${opp.link ? '\nOpen the opportunity: ' + opp.link + '\n' : ''}\nReply to your AIESEC contact if you want help applying.\n\nAIESEC Bardo` });
  return { id };
}
async function setApplication(id, status) {
  if (!APP_STATUSES.includes(status)) throw new HttpError(400, 'Unknown status.');
  const a = await db.get('SELECT * FROM applications WHERE id=?', [id]); if (!a) throw new HttpError(404, 'Not found.');
  await db.run('UPDATE applications SET status=?, updated_at=? WHERE id=?', [status, now(), id]); await log(a.ep_id, 'application', `${status} (opportunity #${a.opp_id})`);
  const target = APP_TO_EP[status], ep = await db.get('SELECT status FROM eps WHERE id=?', [a.ep_id]);
  if (target && ep && STAGES.indexOf(target) > STAGES.indexOf(ep.status)) { await db.run('UPDATE eps SET status=?, updated_at=? WHERE id=?', [target, now(), a.ep_id]); await log(a.ep_id, 'status', `${ep.status} → ${target}`); }
}

// ---------- team ----------
async function team() {
  const members = await db.all('SELECT * FROM members ORDER BY role, dept_id, name'), eps = await db.all(`SELECT member_id FROM eps WHERE member_id IS NOT NULL AND status IN (${ACTIVE.map(() => '?').join(',')})`, ACTIVE), load = {};
  eps.forEach(x => load[x.member_id] = (load[x.member_id] || 0) + 1);
  const modes = {}; for (const d of await db.all('SELECT id FROM departments')) modes[d.id] = await assignMode(d.id);
  return { departments: (await db.all('SELECT * FROM departments ORDER BY id')).map(d => ({ ...d, assign_mode: modes[d.id] })), members: members.map(m => ({ ...m, load: load[m.id] || 0 })) };
}
// Assign several applicants to one manager (or let Bardo balance them by workload with member_id = 'auto', or release them with member_id = null).
// The manager gets one email listing everyone, not one per applicant. Applicants who have not confirmed their email yet are skipped.
async function assignMany(ids, member_id, opts = {}) {
  ids = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Boolean))].slice(0, 200); if (!ids.length) throw new HttpError(400, 'Select at least one applicant.');
  const eps = await db.all(`SELECT * FROM eps WHERE id IN (${ids.map(() => '?').join(',')})`, ids), out = { assigned: 0, skipped: 0, by: {} };
  let target = null; if (member_id === undefined) throw new HttpError(400, 'Choose a manager.');
  if (member_id !== 'auto' && member_id !== null && member_id !== undefined && member_id !== '') { target = await db.get("SELECT * FROM members WHERE id=? AND role='product' AND active=1", [Number(member_id)]); if (!target) throw new HttpError(404, 'That manager is not available. Choose an active team member.'); }
  const lines = {};
  for (const ep of eps) {
    if (['pending_email', 'expired'].includes(ep.status)) { out.skipped++; continue; }
    if (member_id === null || member_id === '') { await db.run('UPDATE eps SET member_id=NULL, updated_at=? WHERE id=?', [now(), ep.id]); await log(ep.id, 'unassigned'); out.assigned++; continue; }
    let m = target;
    if (member_id === 'auto') { const dept = await db.get('SELECT * FROM departments WHERE product=?', [ep.product]); m = await pickMember(dept.id); if (!m) { out.skipped++; continue; } }
    if (ep.member_id === m.id) { out.skipped++; continue; }
    await db.run('UPDATE eps SET member_id=?, dept_id=?, assigned_at=?, updated_at=? WHERE id=?', [m.id, m.dept_id, now(), now(), ep.id]); await log(ep.id, 'reassigned', '→ ' + m.name);
    (lines[m.id] = lines[m.id] || { m, list: [] }).list.push(ep); out.by[m.name] = (out.by[m.name] || 0) + 1; out.assigned++;
  }
  if (opts.notify !== false) for (const { m, list } of Object.values(lines)) await deliver({ kind: 'dept_assignment', to: m.email, ep_id: null, subject: `${list.length} applicant${list.length > 1 ? 's' : ''} assigned to you`, body: `Hi ${m.name.split(' ')[0]},\n\nYou are now the manager of:\n\n${list.map(e => `- ${e.first_name} ${e.last_name}, ${e.phone || e.email} (${e.ref})`).join('\n')}\n\nOpen them in Bardo: ${BASE()}/` });
  return out;
}

async function addMember(b) {
  const name = clean(b.name, 80), email = clean(b.email, 120).toLowerCase(), role = b.role === 'am' ? 'am' : 'product';
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(422, 'Enter a name and a valid email.');
  let dept = null, code = null;
  if (role === 'product') { dept = (await db.get('SELECT id FROM departments WHERE id=?', [b.dept_id]))?.id; if (!dept) throw new HttpError(422, 'Choose a department.'); }
  else { const base = name.split(' ')[0].toLowerCase().replace(/[^a-z0-9]/g, '') || 'am'; code = base; for (let i = 2; await db.get('SELECT id FROM members WHERE code=?', [code]); i++) code = base + i; }
  return { id: await db.insert('INSERT INTO members(name,email,dept_id,role,code,capacity,active) VALUES(?,?,?,?,?,?,1)', [name, email, dept, role, code, role === 'am' ? 0 : Math.min(50, Math.max(1, parseInt(b.capacity) || 8))]), code };
}
// Bulk import: rows = [{name,email,role,dept_id,capacity}]. role is "am" (attraction manager) or "product" (needs dept_id oGV/oGTe/oGTa).
// pause_existing pauses every member that existed before the import (reversible with Resume), only if at least one new member was added.
async function importMembers(rows, pause_existing) {
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'No rows to import.');
  const out = { added: 0, paused: 0, errors: [] }, before = await db.all('SELECT id,email FROM members'), maxId = before.reduce((m, x) => Math.max(m, x.id), 0), seen = new Set(pause_existing ? [] : before.map(x => x.email.toLowerCase()));
  for (const [i, r] of rows.slice(0, 100).entries()) {
    const email = clean(r.email, 120).toLowerCase(), role = clean(r.role, 10).toLowerCase() === 'am' ? 'am' : 'product';
    if (email && seen.has(email)) { out.errors.push(`Row ${i + 1}: ${email} is already in the team.`); continue; }
    try { await addMember({ ...r, role }); seen.add(email); out.added++; } catch (e) { if (!(e instanceof HttpError)) throw e; out.errors.push(`Row ${i + 1}: ${e.message}`); }
  }
  if (pause_existing && out.added) { out.paused = before.length; await db.run('UPDATE members SET active=0 WHERE id<=?', [maxId]); }
  return out;
}
async function updateMember(id, b) { const s = [], p = []; if (b.active !== undefined) { s.push('active=?'); p.push(b.active ? 1 : 0); } if (b.capacity !== undefined) { s.push('capacity=?'); p.push(Math.min(50, Math.max(1, parseInt(b.capacity) || 8))); } if (!s.length) throw new HttpError(400, 'Nothing to update.'); await db.run(`UPDATE members SET ${s.join(',')} WHERE id=?`, [...p, id]); }
async function updateDept(id, email) { email = clean(email, 120).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(422, 'Enter a valid email.'); await db.run('UPDATE departments SET email=? WHERE id=?', [email, id]); }

// ---------- dashboard numbers ----------
async function stats(opts = {}) {
  const t = now(), all = (await db.all('SELECT id,product,status,regions,start_date,created_at,verified_at,assigned_at,capture_mode,am_id,referral,campaign,university,understood,rating,event_interest,join_interest,member_id,email_check,aiesec_account,motivation,duration,LENGTH(cv_text) cv_len FROM eps')).filter(e => !opts.mode || e.capture_mode === opts.mode);
  const opps = await loadOpps(), members = await db.all('SELECT * FROM members'), depts = await db.all('SELECT * FROM departments'); for (const d of depts) d.assign_mode = await assignMode(d.id);
  const idx = s => STAGES.indexOf(s), reached = s => all.filter(e => idx(e.status) >= idx(s)).length;
  const count = (arr, f) => arr.reduce((a, e) => { const k = f(e); a[k] = (a[k] || 0) + 1; return a; }, {});
  const status = count(all, e => e.status), confirmed = all.filter(e => e.verified_at), openOpps = opps.filter(o => match.isOpen({ ...o, slots: o.slots_left }, t));
  const funnel = [['Captured', all.length], ['Email confirmed', confirmed.length], ['Contacted', reached('contacted')], ['Applied', reached('applied')], ['Matched', reached('matched')], ['Approved', reached('approved')], ['Realized', reached('realized')]].map(([stage, n]) => ({ stage, count: n }));
  const days = [...Array(30)].map((_, i) => { const d0 = new Date(t - (29 - i) * DAY); d0.setHours(0, 0, 0, 0); return d0.getTime(); });
  const daily = days.map(d => ({ day: d, guided: all.filter(e => e.created_at >= d && e.created_at < d + DAY && e.capture_mode === 'guided').length, online: all.filter(e => e.created_at >= d && e.created_at < d + DAY && e.capture_mode === 'online').length }));
  const grp = (key, label) => Object.entries(count(all, e => key(e) || label)).map(([name, n]) => { const g = all.filter(e => (key(e) || label) === name); return { name, count: n, confirmed: g.filter(e => e.verified_at).length, realized: g.filter(e => e.status === 'realized').length }; }).sort((a, b) => b.count - a.count);
  const products = Object.entries(PRODUCTS).map(([id, name]) => { const g = all.filter(e => e.product === id), os = openOpps.filter(o => o.product === id);
    return { id, name, captured: g.length, confirmed: g.filter(e => e.verified_at).length, unplaced: g.filter(e => UNPLACED.includes(e.status)).length, realized: g.filter(e => e.status === 'realized').length, openOpps: os.length, openSlots: os.reduce((a, o) => a + o.slots_left, 0), guided: g.filter(e => e.capture_mode === 'guided').length }; });
  const ams = members.filter(m => m.role === 'am').map(m => { const g = all.filter(e => e.am_id === m.id), ans = g.filter(e => e.understood), rated = g.filter(e => e.rating);
    return { id: m.id, name: m.name, code: m.code, active: m.active, count: g.length, confirmedRate: rate(g.filter(e => e.verified_at).length, g.length), understoodRate: ans.length ? ans.filter(e => e.understood === 'Yes').length / ans.length : null, avgRating: rated.length ? rated.reduce((a, e) => a + e.rating, 0) / rated.length : null, realized: g.filter(e => e.status === 'realized').length }; }).sort((a, b) => b.count - a.count);
  const universities = grp(e => (e.university || '').trim(), 'Unknown').slice(0, 8);
  // supply vs demand
  const regionsList = ['Europe', 'Asia', 'South America', 'Egypt', 'Other'], demandSet = all.filter(e => UNPLACED.includes(e.status));
  const supplyDemand = [];
  for (const p of Object.keys(PRODUCTS)) for (const r of regionsList) {
    const demand = demandSet.filter(e => e.product === p && (e.regions || '').split(',').includes(r)).length, supply = openOpps.filter(o => o.product === p && o.region === r).reduce((a, o) => a + o.slots_left, 0);
    if (demand || supply) supplyDemand.push({ product: p, region: r, demand, supply, gap: demand - supply });
  }
  const anywhere = Object.fromEntries(Object.keys(PRODUCTS).map(p => [p, demandSet.filter(e => e.product === p && (e.regions || '') === 'Anywhere').length]));
  const months = [...Array(8)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + i); return d.toISOString().slice(0, 7); });
  const startMonths = months.map(m => ({ month: m, demand: demandSet.filter(e => (e.start_date || '').slice(0, 7) === m).length, supply: openOpps.filter(o => (o.start_date || '').slice(0, 7) === m).reduce((a, o) => a + o.slots_left, 0) }));
  startMonths[0].demand += demandSet.filter(e => (e.start_date || '').slice(0, 7) < months[0]).length; // already available now
  const leads = { join: { yes: all.filter(e => e.join_interest === 'Yes').length, maybe: all.filter(e => e.join_interest === 'Maybe').length }, event: { yes: all.filter(e => e.event_interest === 'Yes').length, maybe: all.filter(e => e.event_interest === 'Maybe').length } };

  // alerts + decisions
  const alerts = [], decisions = [];
  const stuck = all.filter(e => e.status === 'pending_email' && t - e.created_at > 48 * H).length; if (stuck) alerts.push({ level: 'warn', title: `${stuck} applicant${stuck > 1 ? 's' : ''} did not confirm email in 48h`, action: 'The daily reminder already ran. Call them or remove them.', filter: 'pending_email' });
  const slow = all.filter(e => e.status === 'assigned' && t - e.assigned_at > DAY).length; if (slow) alerts.push({ level: 'bad', title: `${slow} assigned applicant${slow > 1 ? 's' : ''} not contacted within 24h`, action: 'Nudge the owner or reassign.', filter: 'assigned' });
  const noMgr = all.filter(e => !e.member_id && ['assigned', 'contacted', 'applied', 'interview'].includes(e.status)).length; if (noMgr) alerts.push({ level: 'warn', title: `${noMgr} applicant${noMgr > 1 ? 's' : ''} waiting for a manager`, action: 'Select them in the Pipeline and assign a manager, or let Bardo balance them.', filter: 'nomgr' });
  const noCv = all.filter(e => UNPLACED.includes(e.status) && !e.cv_len).length; if (noCv >= 3) alerts.push({ level: 'info', title: `${noCv} active applicants have no CV`, action: 'Ask for CVs so matching can use skills, not only the form.', filter: 'nocv' });
  for (const d of depts) { const ms = members.filter(m => m.dept_id === d.id && m.role === 'product' && m.active), cap = ms.reduce((a, m) => a + m.capacity, 0), load = all.filter(e => e.dept_id === d.id && ACTIVE.includes(e.status)).length; if (cap && load / cap > 0.85) alerts.push({ level: 'warn', title: `${d.id} is at ${Math.round(load / cap * 100)}% capacity`, action: 'Add a member or slow down attraction for this product.' }); }
  const closing = openOpps.filter(o => o.deadline && Date.parse(o.deadline) - t < 7 * DAY && Date.parse(o.deadline) > t && !o.proposed); if (closing.length) alerts.push({ level: 'warn', title: `${closing.length} opportunit${closing.length > 1 ? 'ies close' : 'y closes'} within 7 days with nobody proposed`, action: 'Open Matching to find candidates now.', view: 'opps' });

  [...supplyDemand].filter(x => x.gap >= 3).sort((a, b) => b.gap - a.gap).slice(0, 2).forEach(x => decisions.push({ tone: 'bad', title: `Find more ${x.product} opportunities ${x.region === 'Other' ? 'outside the listed regions' : 'in ' + x.region}`, why: x.supply ? `${x.demand} applicants want it and only ${x.supply} slot${x.supply === 1 ? ' is' : 's are'} open.` : `${x.demand} applicants want it and no slot is open.`, view: 'opps' }));
  const overall = rate(confirmed.length, all.length);
  grp(e => e.capture_mode === 'guided' ? 'University (guided)' : (e.referral || 'Online'), 'Online').filter(c => c.count >= 5 && rate(c.confirmed, c.count) < overall - 0.15).slice(0, 1).forEach(c => decisions.push({ tone: 'warn', title: `Fix email confirmation for “${c.name}”`, why: `Only ${Math.round(rate(c.confirmed, c.count) * 100)}% confirm, against ${Math.round(overall * 100)}% overall. Check the typed email at sign-up.`, view: 'attraction' }));
  ams.filter(a => a.count >= 5 && a.understoodRate !== null && a.understoodRate < 0.7).slice(0, 1).forEach(a => decisions.push({ tone: 'warn', title: `Coach ${a.name} on the explanation`, why: `Only ${Math.round(a.understoodRate * 100)}% of the students understood it clearly.`, view: 'attraction' }));
  const bestUni = universities.filter(u => u.count >= 5).sort((a, b) => rate(b.confirmed, b.count) - rate(a.confirmed, a.count))[0]; if (bestUni && universities.length > 2) decisions.push({ tone: 'good', title: `Schedule the next table at ${bestUni.name}`, why: `${bestUni.count} captured and ${Math.round(rate(bestUni.confirmed, bestUni.count) * 100)}% confirmed. Your most reliable campus.`, view: 'attraction' });
  if (leads.join.yes) decisions.push({ tone: 'good', title: `Hand ${leads.join.yes} “join the team” lead${leads.join.yes > 1 ? 's' : ''} to the recruiting VP`, why: 'They said yes in the form. Export them from the Pipeline filter “Wants to join”.', view: 'pipeline' });
  const unmatchedReady = demandSet.filter(e => e.cv_len).length; if (unmatchedReady >= 3 && openOpps.length) decisions.push({ tone: 'good', title: `Run matching for ${unmatchedReady} applicants who have a CV`, why: 'They have not been placed yet and their CV is ready.', view: 'matching' });

  const wk = all.filter(e => t - e.created_at < 7 * DAY).length, pw = all.filter(e => t - e.created_at >= 7 * DAY && t - e.created_at < 14 * DAY).length;
  const departments = depts.map(d => { const mine = all.filter(e => e.dept_id === d.id), ms = members.filter(m => m.dept_id === d.id && m.role === 'product').map(m => ({ ...m, load: all.filter(e => e.member_id === m.id && ACTIVE.includes(e.status)).length, late: all.filter(e => e.member_id === m.id && e.status === 'assigned' && t - e.assigned_at > DAY).length }));
    const cap = ms.filter(m => m.active).reduce((a, m) => a + m.capacity, 0), load = mine.filter(e => ACTIVE.includes(e.status)).length;
    return { ...d, total: mine.length, active: load, realized: mine.filter(e => e.status === 'realized').length, capacity: cap, load, members: ms }; });
  return { total: all.length, status, funnel, daily, products, ams, universities, supplyDemand, anywhere, startMonths, leads, alerts, decisions, departments,
    channels: { mode: [{ name: 'University (guided)', ...grp(e => e.capture_mode === 'guided' ? 'g' : 'o', '').find(x => x.name === 'g') || { count: 0, confirmed: 0, realized: 0 } }, { name: 'Online', ...grp(e => e.capture_mode === 'guided' ? 'g' : 'o', '').find(x => x.name === 'o') || { count: 0, confirmed: 0, realized: 0 } }], referral: grp(e => e.referral, 'Unknown'), campaigns: grp(e => e.campaign, '').filter(c => c.name !== ''), },
    motivations: grp(e => e.motivation, 'Unknown'), durations: grp(e => e.duration, 'Unknown'),
    kpis: { lastWeek: wk, prevWeek: pw, verifyRate: overall, hoursToVerify: median(confirmed.map(e => (e.verified_at - e.created_at) / H)), hoursToAssign: median(all.filter(e => e.assigned_at && e.verified_at).map(e => (e.assigned_at - e.verified_at) / H)), cvRate: rate(all.filter(e => e.cv_len).length, all.length), accountRate: rate(all.filter(e => e.aiesec_account).length, confirmed.length), openOpps: openOpps.length, openSlots: openOpps.reduce((a, o) => a + o.slots_left, 0), realized: status.realized || 0 } };
}

// ---------- automations ----------
async function notifyOpp(oppId) {
  const [opp] = await loadOpps(' WHERE id=?', [oppId]); if (!opp) return 0;
  const dept = await db.get('SELECT * FROM departments WHERE product=?', [opp.product]), top = (await candidatesFor(opp)).filter(x => x.score >= 50).slice(0, 5);
  await db.run('UPDATE opportunities SET notified_at=? WHERE id=?', [now(), oppId]);
  if (!dept || !top.length) return 0;
  await deliver({ kind: 'opp_alert', to: dept.email, subject: `New opportunity “${opp.title}” (${opp.country}): ${top.length} candidate${top.length > 1 ? 's' : ''} found`,
    body: `A ${PRODUCTS[opp.product]} opportunity was added: ${opp.title}, ${opp.country}, ${opp.duration_months} months, starts ${opp.start_date}.\n\nBest candidates among applicants who are not yet placed:\n${top.map(x => `- ${x.ep.name} (${x.score}%, ${x.hasCv ? 'CV ok' : 'no CV'}) ${x.ep.email}`).join('\n')}\n\nOpen Matching in Bardo to propose them: ${BASE()}/` });
  return 1;
}
const AUTOMATIONS = {
  expire_links: { title: 'Expire old confirmation links', when: 'Daily', desc: 'Applicants who never confirmed within 48 hours move to “Link expired”, so your dashboard only counts real leads.',
    run: async () => { const r = await db.all("SELECT id FROM eps WHERE status='pending_email' AND verify_expires<?", [now()]); for (const e of r) { await db.run("UPDATE eps SET status='expired', updated_at=? WHERE id=?", [now(), e.id]); await log(e.id, 'expired'); } return { affected: r.length, detail: `${r.length} expired` }; } },
  remind_unverified: { title: 'Remind applicants to confirm email', when: 'Daily', desc: 'One reminder email to applicants who have not confirmed 24 hours after applying, while their link is still valid.',
    run: async () => { const r = await db.all("SELECT * FROM eps WHERE status='pending_email' AND created_at<? AND verify_expires>? AND reminded_at IS NULL AND verify_token IS NOT NULL", [now() - 24 * H, now()]);
      for (const e of r) { await deliver({ kind: 'reminder', to: e.email, ep_id: e.id, subject: 'Reminder: one click to finish your AIESEC application', body: verifyBody(e.first_name, e.verify_token, e.ref) }); await db.run('UPDATE eps SET reminded_at=? WHERE id=?', [now(), e.id]); await log(e.id, 'reminded'); } return { affected: r.length, detail: `${r.length} reminders sent` }; } },
  nudge_owners: { title: 'Nudge owners who have not made contact', when: 'Daily', desc: 'Emails each member a list of their assigned applicants still untouched after 24 hours, with the department in copy.',
    run: async () => { const r = await db.all("SELECT e.*, m.email m_email, m.name m_name, d.email d_email FROM eps e JOIN members m ON m.id=e.member_id LEFT JOIN departments d ON d.id=e.dept_id WHERE e.status='assigned' AND e.assigned_at<? AND (e.nudged_at IS NULL OR e.nudged_at<?)", [now() - DAY, now() - DAY]);
      const by = {}; r.forEach(e => (by[e.member_id] = by[e.member_id] || []).push(e));
      for (const list of Object.values(by)) { const f = list[0]; await deliver({ kind: 'nudge', to: f.m_email, cc: f.d_email, subject: `${list.length} applicant${list.length > 1 ? 's are' : ' is'} waiting for your call`, body: `Hi ${f.m_name.split(' ')[0]},\n\nThese applicants have waited more than 24 hours:\n\n${list.map(e => `- ${e.first_name} ${e.last_name}, ${e.phone || e.email} (${e.ref})`).join('\n')}\n\nCall them, then move them to “Contacted” in Bardo: ${BASE()}/`, ep_id: null }); for (const e of list) await db.run('UPDATE eps SET nudged_at=? WHERE id=?', [now(), e.id]); }
      return { affected: r.length, detail: `${r.length} applicants, ${Object.keys(by).length} members nudged` }; } },
  opportunity_alerts: { title: 'Alert departments about candidates for new opportunities', when: 'Daily and on every new opportunity', desc: 'When an opportunity is added, Bardo ranks unplaced applicants and emails the department the top matches (score 50 or more).',
    run: async () => { const r = await db.all("SELECT id FROM opportunities WHERE status='open' AND notified_at IS NULL LIMIT 20"); let n = 0; for (const o of r) n += await notifyOpp(o.id); return { affected: r.length, detail: `${r.length} opportunities checked, ${n} alerts sent` }; } },
  nms_reminders: { title: 'Remind members about the National Membership Survey', when: 'Daily', desc: 'Emails members who have not finished an open survey every few days (you choose how many), up to a maximum, with a last call before it closes. Closes surveys after their date.',
    run: async () => require('./nms').runSurveyReminders() },
  activity_reminders: { title: 'Remind members about LC activities', when: 'Daily', desc: 'Emails invited members three days before a mandatory activity and the day before any activity. Members who declined are left alone.',
    run: async () => require('./nms').runActivityReminders() },
  google_calendar_sync: { title: 'Sync the Google Calendar', when: 'Daily and when the calendar is opened', desc: 'Sends changes made in Bardo to Google Calendar and brings back changes made in Google. Needs the Google settings (see README).',
    run: async () => { const r = await require('./cal').sync(); if (!r.configured) return { affected: 0, detail: 'Google Calendar is not connected yet' }; if (!r.ok) return { affected: 0, detail: 'Failed: ' + r.error }; return { affected: r.pushed + r.created + r.updated + r.deleted, detail: `${r.pushed} sent, ${r.created} new, ${r.updated} updated, ${r.deleted} removed` + (r.errors.length ? `, ${r.errors.length} errors` : '') }; } },
  weekly_digest: { title: 'Weekly KPI digest', when: 'Mondays', desc: 'Emails the weekly numbers and top decisions to the address in DIGEST_TO.',
    run: async (force) => { if (!force && new Date().getUTCDay() !== 1) return { affected: 0, detail: 'Skipped, runs on Mondays' }; const to = process.env.DIGEST_TO; if (!to) return { affected: 0, detail: 'Set DIGEST_TO to receive the digest' };
      const s = await stats(); await deliver({ kind: 'digest', to, subject: `AIESEC Bardo weekly digest: ${s.kpis.lastWeek} new applicants`, body: `This week: ${s.kpis.lastWeek} new applicants (${s.kpis.prevWeek} the week before).\nEmail confirmed: ${Math.round(s.kpis.verifyRate * 100)}%\nRealized: ${s.kpis.realized}\nOpen opportunities: ${s.kpis.openOpps} (${s.kpis.openSlots} slots)\n\nDecisions:\n${s.decisions.map(d => `- ${d.title}: ${d.why}`).join('\n') || '- Nothing urgent.'}\n\nOpen the dashboard: ${BASE()}/` }); return { affected: 1, detail: 'Digest sent' }; } },
};
async function runAutomation(name, force) {
  await db.ready(); const a = AUTOMATIONS[name]; if (!a) throw new HttpError(404, 'Unknown automation.');
  let r; try { r = await a.run(force); } catch (e) { r = { affected: 0, detail: 'Failed: ' + e.message }; }
  await db.run('INSERT INTO automation_runs(ts,name,affected,detail) VALUES(?,?,?,?)', [now(), name, r.affected, r.detail]); return { name, ...r };
}
async function runDaily() { const out = []; for (const n of Object.keys(AUTOMATIONS)) out.push(await runAutomation(n)); return out; }
async function automationsInfo() {
  const runs = await db.all('SELECT * FROM automation_runs ORDER BY ts DESC LIMIT 100');
  return { items: Object.entries(AUTOMATIONS).map(([id, a]) => ({ id, title: a.title, when: a.when, desc: a.desc, last: runs.find(r => r.name === id) || null })), history: runs.slice(0, 15), mail: { real: !!process.env.RESEND_API_KEY, webhook: !!process.env.WEBHOOK_URL, digest: !!process.env.DIGEST_TO } };
}
const outbox = () => db.all('SELECT * FROM outbox ORDER BY ts DESC LIMIT 100');

module.exports = { cleanFilters, addApplicant, importApplicants, oppByLink, setAssignMode, assignMany, clean, cleanLong, deliver, now, HttpError, importMembers, register, verify, publicConfig, listEps, getEp, setStatus, reassign, resend, setCv, setAccount, listOpps, createOpp, importOpps, updateOpp, deleteOpp, matchOpp, matchProfile, matchEp, propose, setApplication,
  team, addMember, updateMember, updateDept, stats, runAutomation, runDaily, automationsInfo, outbox, constants: { PRODUCTS, STATUSES, STAGES, APP_STATUSES, REGIONS, COUNTRIES: match.COUNTRIES, BACKGROUNDS: match.BACKGROUNDS, LANGUAGES: match.LANG_LIST, LOGISTICS: match.LOGISTIC_LABELS } };
