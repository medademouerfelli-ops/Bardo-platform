'use strict';
// TM Corner: LC members (roster + onboarding), activities declared by the Executive Board (LC building), attendance, leadership reviews.
const db = require('./db'), cal = require('./cal');
const { HttpError, clean, cleanLong, deliver, now } = require('./core');

const DAY = 864e5;
const STATUS = { active: 'Active', at_risk: 'At risk', on_leave: 'On leave', alumni: 'Alumni' };
const KINDS = { team_building: 'Team building', training: 'Training', social: 'Social', meeting: 'Meeting', conference: 'Conference', recruitment: 'Recruitment', community_service: 'Community service', other: 'Other' };
const ATT = ['invited', 'confirmed', 'declined', 'attended', 'absent'];
const ONBOARDING = [['induction', 'Induction session'], ['contract', 'Signed membership form'], ['account', 'AIESEC account created'], ['team_intro', 'Met the team'], ['goals', 'First goals agreed']];
const QUALITIES = ['empowering', 'solution', 'world', 'aware'];
const BASE = () => (process.env.BASE_URL || '').replace(/\/$/, '');
const num = v => { const n = Number(v); return isNaN(n) ? null : n; };
const dateMs = v => { const t = typeof v === 'number' ? v : Date.parse(v); return isNaN(t) ? null : t; };

// ---------- members ----------
function memberFields(b, prev = {}) {
  const name = clean(b.name ?? prev.name, 100); if (name.length < 2) throw new HttpError(422, 'Enter the member’s name.');
  const email = clean(b.email ?? prev.email ?? '', 120).toLowerCase(); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(422, 'That email address does not look right.');
  const status = STATUS[b.status] ? b.status : (prev.status || 'active');
  const joined = b.joined_at === undefined ? prev.joined_at : (b.joined_at ? dateMs(b.joined_at) : now());
  if (joined === null && b.joined_at) throw new HttpError(422, 'The joining date is not valid.');
  return { name, email: email || null, phone: clean(b.phone ?? prev.phone ?? '', 40), team: clean(b.team ?? prev.team ?? '', 60), job_title: clean(b.job_title ?? prev.job_title ?? '', 80), status, joined_at: joined || now(), notes: cleanLong(b.notes ?? prev.notes ?? '', 3000) };
}
async function addLcMember(b) {
  const f = memberFields(b), t = now();
  if (f.email && await db.get('SELECT id FROM lc_members WHERE LOWER(email)=?', [f.email])) throw new HttpError(409, 'A member with this email already exists.');
  return { id: await db.insert('INSERT INTO lc_members(name,email,phone,team,job_title,status,joined_at,notes,onboarding,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', [f.name, f.email, f.phone, f.team, f.job_title, f.status, f.joined_at, f.notes, '', t, t]) };
}
async function updateLcMember(id, b) {
  const m = await db.get('SELECT * FROM lc_members WHERE id=?', [id]); if (!m) throw new HttpError(404, 'Member not found.');
  const f = memberFields(b, m);
  if (f.email && await db.get('SELECT id FROM lc_members WHERE LOWER(email)=? AND id<>?', [f.email, id])) throw new HttpError(409, 'Another member has this email.');
  let ob = m.onboarding;
  if (Array.isArray(b.onboarding)) ob = b.onboarding.filter(k => ONBOARDING.some(o => o[0] === k)).join(',');
  await db.run('UPDATE lc_members SET name=?,email=?,phone=?,team=?,job_title=?,status=?,joined_at=?,notes=?,onboarding=?,updated_at=? WHERE id=?', [f.name, f.email, f.phone, f.team, f.job_title, f.status, f.joined_at, f.notes, ob, now(), id]);
}
async function deleteLcMember(id) { await db.run('DELETE FROM lc_attendance WHERE member_id=?', [id]); await db.run('DELETE FROM lc_reviews WHERE member_id=?', [id]); await db.run('DELETE FROM lc_members WHERE id=?', [id]); }
async function importLcMembers(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'No rows to import.');
  const out = { added: 0, errors: [] };
  for (const [i, r] of rows.slice(0, 300).entries()) { try { await addLcMember(r); out.added++; } catch (e) { if (!(e instanceof HttpError)) throw e; out.errors.push(`Row ${i + 1}: ${e.message}`); } }
  return out;
}

// ---------- activities (declared by the Executive Board) ----------
function activityFields(b, prev = {}) {
  const title = clean(b.title ?? prev.title, 120); if (title.length < 3) throw new HttpError(422, 'Give the activity a title.');
  const s = dateMs(b.starts_at ?? prev.starts_at); if (s === null) throw new HttpError(422, 'Choose when the activity starts.');
  let e = dateMs(b.ends_at ?? prev.ends_at); if (e === null) e = s + 2 * 36e5; if (e < s) throw new HttpError(422, 'The activity cannot end before it starts.');
  const declared = clean(b.declared_by ?? prev.declared_by, 100); if (!declared) throw new HttpError(422, 'Say which Executive Board member declares this activity.');
  return { title, kind: KINDS[b.kind] ? b.kind : (prev.kind || 'other'), description: cleanLong(b.description ?? prev.description ?? '', 3000), starts_at: s, ends_at: e, location: clean(b.location ?? prev.location ?? '', 200), mandatory: b.mandatory === undefined ? (prev.mandatory || 0) : (b.mandatory ? 1 : 0), declared_by: declared };
}
async function invitees(invite, team) {
  if (invite === 'all') return db.all("SELECT * FROM lc_members WHERE status IN ('active','at_risk')");
  if (invite === 'team') { if (!team) throw new HttpError(422, 'Choose the team to invite.'); return db.all("SELECT * FROM lc_members WHERE status IN ('active','at_risk') AND team=?", [team]); }
  return [];
}
async function declareActivity(b) {
  const f = activityFields(b), t = now();
  const people = await invitees(b.invite || 'all', clean(b.team, 60));
  const id = await db.insert('INSERT INTO lc_activities(title,kind,description,starts_at,ends_at,location,mandatory,declared_by,status,outcome,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', [f.title, f.kind, f.description, f.starts_at, f.ends_at, f.location, f.mandatory, f.declared_by, 'planned', '', t, t]);
  for (const m of people) await db.run('INSERT INTO lc_attendance(activity_id,member_id,status,updated_at) VALUES(?,?,?,?)', [id, m.id, 'invited', t]);
  const ev = await cal.createEvent({ title: f.title, description: [f.description, `Declared by ${f.declared_by}`].filter(Boolean).join('\n'), location: f.location, starts_at: f.starts_at, ends_at: f.ends_at, kind: 'activity' }, { ref_type: 'activity', ref_id: id, kind: 'activity' });
  await db.run('UPDATE lc_activities SET cal_event_id=? WHERE id=?', [ev.id, id]);
  let emailed = 0;
  if (b.notify) for (const m of people.filter(x => x.email)) {
    await deliver({ kind: 'lc_activity', to: m.email, ep_id: null, subject: `${f.mandatory ? '[Mandatory] ' : ''}${f.title} · ${new Date(f.starts_at).toISOString().slice(0, 10)}`,
      body: `Hi ${m.name.split(' ')[0]},\n\nThe Executive Board declared a new LC activity:\n\n${f.title} (${KINDS[f.kind]})\nWhen: ${new Date(f.starts_at).toUTCString()}\n${f.location ? 'Where: ' + f.location + '\n' : ''}${f.mandatory ? 'Attendance is mandatory.\n' : ''}${f.description ? '\n' + f.description + '\n' : ''}\nDeclared by ${f.declared_by}.${BASE() ? '\n\n' + BASE() + '/' : ''}` }); emailed++;
  }
  return { id, invited: people.length, emailed, sync: ev.sync };
}
async function getActivity(id) { const a = await db.get('SELECT * FROM lc_activities WHERE id=?', [id]); if (!a) throw new HttpError(404, 'Activity not found.'); return a; }
async function updateActivity(id, b) {
  const a = await getActivity(id), t = now(); let f = a;
  if (b.title !== undefined || b.starts_at !== undefined || b.ends_at !== undefined || b.declared_by !== undefined || b.kind !== undefined || b.location !== undefined || b.description !== undefined || b.mandatory !== undefined) f = { ...a, ...activityFields(b, a) };
  const status = b.status === undefined ? a.status : (['planned', 'done', 'cancelled'].includes(b.status) ? b.status : null); if (!status) throw new HttpError(422, 'Unknown status.');
  const outcome = b.outcome === undefined ? a.outcome : cleanLong(b.outcome, 3000);
  await db.run('UPDATE lc_activities SET title=?,kind=?,description=?,starts_at=?,ends_at=?,location=?,mandatory=?,declared_by=?,status=?,outcome=?,updated_at=? WHERE id=?', [f.title, f.kind, f.description, f.starts_at, f.ends_at, f.location, f.mandatory, f.declared_by, status, outcome, t, id]);
  let sync = null;
  if (a.cal_event_id) {
    const ev = await db.get('SELECT id FROM calendar_events WHERE id=? AND deleted=0', [a.cal_event_id]);
    if (ev) { if (status === 'cancelled') sync = (await cal.deleteEvent(ev.id, { internal: true })).sync; else sync = (await cal.updateEvent(ev.id, { title: f.title, description: [f.description, `Declared by ${f.declared_by}`].filter(Boolean).join('\n'), location: f.location, starts_at: f.starts_at, ends_at: f.ends_at }, { internal: true })).sync; }
    if (status === 'cancelled') await db.run('UPDATE lc_activities SET cal_event_id=NULL WHERE id=?', [id]);
  }
  return { sync };
}
async function deleteActivity(id) {
  const a = await getActivity(id);
  if (a.cal_event_id && await db.get('SELECT id FROM calendar_events WHERE id=? AND deleted=0', [a.cal_event_id])) await cal.deleteEvent(a.cal_event_id, { internal: true });
  await db.run('DELETE FROM lc_attendance WHERE activity_id=?', [id]); await db.run('DELETE FROM lc_activities WHERE id=?', [id]);
}
async function activityDetail(id) {
  const a = await getActivity(id);
  const rows = await db.all('SELECT t.member_id,t.status,m.name,m.team,m.status mstatus FROM lc_attendance t JOIN lc_members m ON m.id=t.member_id WHERE t.activity_id=? ORDER BY m.name', [id]);
  return { ...a, attendance: rows };
}
// statuses: { memberId: 'attended' | ... }. Members not yet on the list can be added by setting a status.
async function setAttendance(activity_id, statuses) {
  await getActivity(activity_id); let n = 0;
  for (const [mid, st] of Object.entries(statuses || {})) {
    if (!ATT.includes(st)) throw new HttpError(422, 'Unknown attendance status.');
    if (!await db.get('SELECT id FROM lc_members WHERE id=?', [+mid])) continue;
    await db.run('INSERT INTO lc_attendance(activity_id,member_id,status,updated_at) VALUES(?,?,?,?) ON CONFLICT(activity_id,member_id) DO UPDATE SET status=excluded.status, updated_at=excluded.updated_at', [activity_id, +mid, st, now()]); n++;
  }
  return { updated: n };
}
async function listActivities() {
  const acts = await db.all('SELECT * FROM lc_activities ORDER BY starts_at DESC LIMIT 300');
  const att = await db.all('SELECT activity_id,status,COUNT(*) c FROM lc_attendance GROUP BY activity_id,status');
  return acts.map(a => { const c = {}; att.filter(x => x.activity_id === a.id).forEach(x => c[x.status] = Number(x.c)); const invited = Object.values(c).reduce((s, v) => s + v, 0); return { ...a, counts: c, invited, rate: invited && a.status === 'done' ? Math.round(((c.attended || 0) / invited) * 100) : null }; });
}

// ---------- leadership reviews (LDQ: empowering, solution oriented, world citizen, self-aware) ----------
async function addReview(member_id, b) {
  if (!await db.get('SELECT id FROM lc_members WHERE id=?', [member_id])) throw new HttpError(404, 'Member not found.');
  const sc = {}; for (const q of QUALITIES) { const v = num(b[q]); if (v === null || v < 1 || v > 5 || !Number.isInteger(v)) throw new HttpError(422, 'Score each quality from 1 to 5.'); sc[q] = v; }
  const reviewer = clean(b.reviewer, 100); if (!reviewer) throw new HttpError(422, 'Say who gives this review.');
  return { id: await db.insert('INSERT INTO lc_reviews(member_id,reviewed_at,reviewer,empowering,solution,world,aware,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?)', [member_id, now(), reviewer, sc.empowering, sc.solution, sc.world, sc.aware, cleanLong(b.notes, 3000), now()]) };
}
async function listReviews(member_id) { return db.all('SELECT * FROM lc_reviews WHERE member_id=? ORDER BY reviewed_at DESC', [member_id]); }
async function deleteReview(id) { await db.run('DELETE FROM lc_reviews WHERE id=?', [id]); }

// ---------- lists and overview ----------
async function listMembers() {
  const ms = await db.all('SELECT * FROM lc_members ORDER BY name');
  const att = await db.all("SELECT t.member_id,t.status,a.status astatus FROM lc_attendance t JOIN lc_activities a ON a.id=t.activity_id WHERE a.status='done'");
  const rev = await db.all('SELECT member_id,reviewed_at,empowering,solution,world,aware FROM lc_reviews ORDER BY reviewed_at DESC');
  const t = now();
  return ms.map(m => {
    const mine = att.filter(x => x.member_id === m.id), attended = mine.filter(x => x.status === 'attended').length;
    const last = rev.find(r => r.member_id === m.id), done = m.onboarding ? m.onboarding.split(',').filter(Boolean) : [], signals = [];
    const participation = mine.length >= 3 ? Math.round((attended / mine.length) * 100) : null;
    if (m.status === 'at_risk') signals.push('Marked at risk');
    if (participation !== null && participation < 50 && ['active', 'at_risk'].includes(m.status)) signals.push(`Low participation (${participation}%)`);
    if (m.status === 'active' && done.length < ONBOARDING.length && t - m.joined_at > 30 * DAY) signals.push('Onboarding unfinished after 30 days');
    if (m.status === 'active' && !last && t - m.joined_at > 60 * DAY) signals.push('No leadership review yet');
    return { ...m, onboarding: done, participation, records: mine.length, lastReview: last ? { at: last.reviewed_at, avg: Math.round(((last.empowering + last.solution + last.world + last.aware) / 4) * 10) / 10 } : null, signals };
  });
}
async function overview() {
  const ms = await listMembers(), acts = await listActivities(), t = now();
  const by = {}; ms.forEach(m => by[m.status] = (by[m.status] || 0) + 1);
  const teams = {}; ms.filter(m => ['active', 'at_risk'].includes(m.status)).forEach(m => { const k = m.team || 'No team'; teams[k] = (teams[k] || 0) + 1; });
  const done = acts.filter(a => a.status === 'done' && a.rate !== null), last90 = acts.filter(a => a.status !== 'cancelled' && a.starts_at > t - 90 * DAY && a.starts_at < t);
  const upcoming = acts.filter(a => a.status === 'planned' && a.starts_at >= t - DAY).sort((a, b) => a.starts_at - b.starts_at);
  const alerts = ms.filter(m => m.signals.length).map(m => ({ id: m.id, name: m.name, team: m.team, signals: m.signals }));
  const awaiting = acts.filter(a => a.status === 'planned' && a.ends_at < t).length;
  return { counts: { total: ms.length, active: by.active || 0, at_risk: by.at_risk || 0, on_leave: by.on_leave || 0, alumni: by.alumni || 0 }, teams: Object.entries(teams).map(([team, n]) => ({ team, n })).sort((a, b) => b.n - a.n),
    avgParticipation: done.length ? Math.round(done.reduce((s, a) => s + a.rate, 0) / done.length) : null, activities90: last90.length, upcoming: upcoming.slice(0, 5), awaitingReport: awaiting, alerts };
}
const constants = { STATUS, KINDS, ATT, ONBOARDING: ONBOARDING.map(([id, label]) => ({ id, label })), QUALITIES };

module.exports = { addLcMember, updateLcMember, deleteLcMember, importLcMembers, declareActivity, updateActivity, deleteActivity, activityDetail, setAttendance, listActivities, addReview, listReviews, deleteReview, listMembers, overview, constants };
