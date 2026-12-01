'use strict';
// LC member notices: the National Membership Survey (NMS) tracker with automatic reminders, announcements, and reminders before LC activities.
// Bardo never sees what a member answers. It only records who has finished, so the survey stays honest and private.
const crypto = require('crypto');
const db = require('./db');
const { HttpError, clean, cleanLong, deliver, now } = require('./core');

const DAY = 864e5, HOUR = 36e5;
const BASE = () => (process.env.BASE_URL || '').replace(/\/$/, '');
const first = n => String(n || '').split(' ')[0] || 'there';
const dayStr = ms => new Date(ms).toISOString().slice(0, 10);
const tok = () => crypto.randomBytes(18).toString('hex');
const DEFAULT_INTRO = `The National Membership Survey is not an exam nor an investigation.
• There are no right or wrong answers
• Your feedback is treated seriously and respectfully
• You can answer in English, French, Arabic, Tunisian… whatever makes you express yourself best
• Honest answers > perfect answers

Your answers help your LC understand the real situation and improve the experience for everyone. So yes, your opinion actually matters here ❤️
This takes just a few minutes, but your feedback can create real change. So don't hold back, this is your space 🫶`;

async function audienceMembers(audience) {
  const base = "SELECT * FROM lc_members WHERE status IN ('active','at_risk') AND email IS NOT NULL AND email<>''";
  if (!audience || audience === 'all') return db.all(base);
  if (audience.startsWith('team:')) return db.all(base + ' AND team=?', [audience.slice(5)]);
  throw new HttpError(422, 'Choose who should get the survey.');
}
function surveyMail(s, m, row, kind, left) {
  const confirm = `${BASE()}/nms/${row.token}`;
  const tail = `Open the survey: ${s.link}\n\nAlready filled it? Tell us in one click so we stop reminding you: ${confirm}\n\nBardo only records that you finished. It never sees your answers.`;
  const deadline = s.closes_at ? `\nThe survey closes on ${dayStr(s.closes_at)}${left !== null ? ` (${left <= 0 ? 'today' : left === 1 ? 'tomorrow' : 'in ' + left + ' days'})` : ''}.\n` : '';
  if (kind === 'nms') return { subject: `${s.title}: your voice matters`, body: `Hey ${first(m.name)}! 📣\n\n${s.intro || DEFAULT_INTRO}\n${deadline}\n${tail}\n` };
  const last = left !== null && left <= 2;
  return { subject: last ? `Last call: ${s.title} closes ${left <= 0 ? 'today' : left === 1 ? 'tomorrow' : 'soon'}` : `Reminder: ${s.title} is waiting for you`,
    body: `Hi ${first(m.name)},\n\nWe have not seen your ${s.title} yet. ${last ? 'This is the last reminder.' : 'It takes a few minutes and there are no right or wrong answers.'}\n${deadline}\n${tail}\n` };
}
async function sendSurveyMail(s, m, row, kind) {
  const left = s.closes_at ? Math.ceil((s.closes_at - now()) / DAY) : null, { subject, body } = surveyMail(s, m, row, kind, left);
  await deliver({ kind, to: m.email, ep_id: null, subject, body });
  await db.run('UPDATE nms_members SET sent=sent+1, last_sent_at=? WHERE id=?', [now(), row.id]);
}

async function createSurvey(b) {
  const title = clean(b.title, 100) || 'National Membership Survey', link = clean(b.link, 400);
  if (!/^https?:\/\//i.test(link)) throw new HttpError(422, 'Paste the survey link. It must start with https://');
  const closes = b.closes_at ? Date.parse(b.closes_at + (/^\d{4}-\d{2}-\d{2}$/.test(b.closes_at) ? 'T23:59:00' : '')) : null;
  if (b.closes_at && isNaN(closes)) throw new HttpError(422, 'The closing date is not valid.');
  const remind = Math.min(30, Math.max(1, parseInt(b.remind_days) || 3)), max = Math.min(10, Math.max(0, b.max_reminders === undefined ? 4 : parseInt(b.max_reminders) || 0));
  const people = await audienceMembers(b.audience || 'all');
  if (!people.length) throw new HttpError(422, 'No active member with an email address matches. Add members with emails in TM Corner first.');
  const id = await db.insert('INSERT INTO nms_surveys(title,link,intro,closes_at,remind_days,max_reminders,audience,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)', [title, link, cleanLong(b.intro || '', 2000) || null, closes, remind, max, b.audience || 'all', 'open', now()]);
  const s = await db.get('SELECT * FROM nms_surveys WHERE id=?', [id]); let sent = 0;
  for (const m of people) {
    const rid = await db.insert('INSERT INTO nms_members(survey_id,member_id,token,status) VALUES(?,?,?,?)', [id, m.id, tok(), 'pending']);
    if (b.notify !== false) { await sendSurveyMail(s, m, { id: rid, token: (await db.get('SELECT token FROM nms_members WHERE id=?', [rid])).token }, 'nms'); sent++; }
  }
  return { id, members: people.length, sent };
}
async function listSurveys() {
  const ss = await db.all('SELECT * FROM nms_surveys ORDER BY created_at DESC LIMIT 30'), rows = await db.all('SELECT survey_id,status,COUNT(*) c FROM nms_members GROUP BY survey_id,status');
  return ss.map(s => { const done = Number((rows.find(r => r.survey_id === s.id && r.status === 'done') || {}).c || 0), pending = Number((rows.find(r => r.survey_id === s.id && r.status === 'pending') || {}).c || 0), total = done + pending;
    return { ...s, done, pending, total, rate: total ? Math.round(done / total * 100) : 0, overdue: s.status === 'open' && s.closes_at && s.closes_at < now() }; });
}
async function surveyDetail(id) {
  const s = (await listSurveys()).find(x => x.id === Number(id)); if (!s) throw new HttpError(404, 'Survey not found.');
  const rows = await db.all('SELECT n.id,n.member_id,n.status,n.done_at,n.how,n.sent,n.last_sent_at,m.name,m.team,m.email,m.status mstatus FROM nms_members n JOIN lc_members m ON m.id=n.member_id WHERE n.survey_id=? ORDER BY n.status DESC, m.name', [id]);
  const teams = {}; rows.forEach(r => { const k = r.team || 'No team', t = teams[k] = teams[k] || { team: k, done: 0, total: 0 }; t.total++; if (r.status === 'done') t.done++; });
  return { ...s, rows, teams: Object.values(teams).sort((a, b) => a.done / a.total - b.done / b.total) };
}
async function markDone(survey_id, member_ids, how = 'manual', done = true) {
  let n = 0; for (const mid of member_ids || []) { const r = await db.run('UPDATE nms_members SET status=?, done_at=?, how=? WHERE survey_id=? AND member_id=?', [done ? 'done' : 'pending', done ? now() : null, done ? how : null, survey_id, +mid]); n++; }
  return { updated: n };
}
// A pasted list of emails or names (for example the respondents exported from the survey form) marks those members as done.
async function importDone(survey_id, text) {
  const rows = await db.all('SELECT n.member_id,m.name,m.email FROM nms_members n JOIN lc_members m ON m.id=n.member_id WHERE n.survey_id=?', [survey_id]);
  const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9@. ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const items = String(text || '').split(/[\n,;\t]+/).map(norm).filter(Boolean), ids = new Set(), unmatched = [];
  for (const it of items) { const hit = rows.find(r => norm(r.email) === it || norm(r.name) === it); if (hit) ids.add(hit.member_id); else unmatched.push(it); }
  await markDone(survey_id, [...ids], 'import'); return { matched: ids.size, unmatched: unmatched.slice(0, 20) };
}
async function confirmByToken(token) {
  const r = token && await db.get('SELECT n.*,s.title,m.name FROM nms_members n JOIN nms_surveys s ON s.id=n.survey_id JOIN lc_members m ON m.id=n.member_id WHERE n.token=?', [String(token)]);
  if (!r) return { state: 'invalid' }; if (r.status === 'done') return { state: 'already', title: r.title, name: r.name };
  await db.run("UPDATE nms_members SET status='done', done_at=?, how='member' WHERE id=?", [now(), r.id]); return { state: 'ok', title: r.title, name: r.name };
}
async function setSurveyStatus(id, status) {
  if (!['open', 'closed'].includes(status)) throw new HttpError(422, 'Unknown status.'); await db.run('UPDATE nms_surveys SET status=? WHERE id=?', [status, id]); return {};
}
async function deleteSurvey(id) { await db.run('DELETE FROM nms_members WHERE survey_id=?', [id]); await db.run('DELETE FROM nms_surveys WHERE id=?', [id]); }
// Sends a reminder now to everyone still pending (the "Remind now" button). Respects nothing but the open status.
async function remindNow(id) {
  const s = await db.get('SELECT * FROM nms_surveys WHERE id=?', [id]); if (!s) throw new HttpError(404, 'Survey not found.'); if (s.status !== 'open') throw new HttpError(409, 'This survey is closed.');
  const rows = await db.all("SELECT n.*,m.name,m.email,m.status mstatus FROM nms_members n JOIN lc_members m ON m.id=n.member_id WHERE n.survey_id=? AND n.status='pending'", [id]); let n = 0;
  for (const r of rows) if (r.email && ['active', 'at_risk'].includes(r.mstatus)) { await sendSurveyMail(s, r, r, 'nms_reminder'); n++; }
  return { sent: n };
}
// Daily job. Reminds members who have not finished, every `remind_days`, up to `max_reminders`, until the survey closes. Closes surveys past their date.
async function runSurveyReminders() {
  const t = now(); let sent = 0, closed = 0, open = 0;
  for (const s of await db.all("SELECT * FROM nms_surveys WHERE status='open'")) {
    if (s.closes_at && s.closes_at + DAY < t) { await db.run("UPDATE nms_surveys SET status='closed' WHERE id=?", [s.id]); closed++; continue; }
    open++;
    const rows = await db.all("SELECT n.*,m.name,m.email,m.status mstatus FROM nms_members n JOIN lc_members m ON m.id=n.member_id WHERE n.survey_id=? AND n.status='pending'", [s.id]);
    for (const r of rows) {
      if (!r.email || !['active', 'at_risk'].includes(r.mstatus)) continue;
      const reminders = Math.max(0, r.sent - 1), left = s.closes_at ? Math.ceil((s.closes_at - t) / DAY) : null;
      const due = !r.last_sent_at || t - r.last_sent_at >= (s.remind_days * DAY - 6 * HOUR) || (left !== null && left <= 1 && t - r.last_sent_at >= DAY - 6 * HOUR);
      if (r.sent && reminders >= s.max_reminders) continue;
      if (due) { await sendSurveyMail(s, r, r, r.sent ? 'nms_reminder' : 'nms'); sent++; }
    }
  }
  return { affected: sent, detail: `${sent} reminder${sent === 1 ? '' : 's'} sent for ${open} open survey${open === 1 ? '' : 's'}${closed ? `, ${closed} closed` : ''}` };
}

// ---------- announcements ----------
async function announce(b) {
  const subject = clean(b.subject, 120), text = cleanLong(b.body, 4000); if (subject.length < 3) throw new HttpError(422, 'Write a subject.'); if (text.length < 5) throw new HttpError(422, 'Write the message.');
  let people;
  if (b.to === 'team') { if (!b.team) throw new HttpError(422, 'Choose a team.'); people = await db.all("SELECT * FROM lc_members WHERE status IN ('active','at_risk') AND team=? AND email<>''", [clean(b.team, 60)]); }
  else if (b.to === 'at_risk') people = await db.all("SELECT * FROM lc_members WHERE status='at_risk' AND email<>''");
  else if (b.to === 'ids') people = (await db.all("SELECT * FROM lc_members WHERE email<>''")).filter(m => (b.ids || []).map(Number).includes(m.id));
  else people = await db.all("SELECT * FROM lc_members WHERE status IN ('active','at_risk') AND email<>''");
  people = people.filter(m => m.email);
  if (!people.length) throw new HttpError(422, 'Nobody with an email address matches that audience.');
  for (const m of people) await deliver({ kind: 'lc_notice', to: m.email, ep_id: null, subject, body: `Hi ${first(m.name)},\n\n${text}\n\n— ${clean(b.from, 80) || 'AIESEC Executive Board'}\n` });
  return { sent: people.length };
}

// ---------- reminders before LC activities ----------
// Members who were invited and have not declined get one email about 3 days before a mandatory activity and one the day before any activity.
async function runActivityReminders() {
  const t = now(); let sent = 0, acts = 0;
  for (const a of await db.all("SELECT * FROM lc_activities WHERE status='planned' AND starts_at>? AND starts_at<?", [t, t + 4 * DAY])) {
    const until = a.starts_at - t, stage = until <= 36 * HOUR ? '1d' : (a.mandatory ? '3d' : null); if (!stage) continue;
    const key = `actrem:${a.id}:${stage}`; if (await db.get('SELECT k FROM settings WHERE k=?', [key])) continue;
    const who = await db.all("SELECT m.* FROM lc_attendance t JOIN lc_members m ON m.id=t.member_id WHERE t.activity_id=? AND t.status IN ('invited','confirmed') AND m.email<>'' AND m.status IN ('active','at_risk')", [a.id]);
    for (const m of who) { await deliver({ kind: 'lc_reminder', to: m.email, ep_id: null, subject: `${stage === '1d' ? 'Tomorrow' : 'In 3 days'}: ${a.title}`, body: `Hi ${first(m.name)},\n\nA reminder about ${a.mandatory ? 'a mandatory ' : 'an '}LC activity:\n\n${a.title}\nWhen: ${new Date(a.starts_at).toUTCString()}\n${a.location ? 'Where: ' + a.location + '\n' : ''}${a.description ? '\n' + a.description + '\n' : ''}\nCan't come? Tell the Executive Board as early as you can.\n` }); sent++; }
    await db.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO NOTHING', [key, String(t)]); acts++;
  }
  return { affected: sent, detail: `${sent} reminder${sent === 1 ? '' : 's'} for ${acts} activit${acts === 1 ? 'y' : 'ies'}` };
}

async function openSummary() { return (await listSurveys()).filter(s => s.status === 'open').map(s => ({ id: s.id, title: s.title, done: s.done, total: s.total, rate: s.rate, closes_at: s.closes_at })); }

module.exports = { openSummary, createSurvey, listSurveys, surveyDetail, markDone, importDone, confirmByToken, setSurveyStatus, deleteSurvey, remindNow, runSurveyReminders, announce, runActivityReminders, DEFAULT_INTRO };
