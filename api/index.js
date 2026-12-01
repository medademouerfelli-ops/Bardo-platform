'use strict';
// Single serverless function: every /api/* route and /verify land here (see vercel.json rewrites).
const crypto = require('crypto');
const core = require('../lib/core'), nms = require('../lib/nms'), db = require('../lib/db'), tm = require('../lib/tm'), cal = require('../lib/cal'), links = require('../lib/links'), aiesec = require('../lib/aiesec');
const { HttpError } = core;

const json = (res, code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
const html = (res, code, s) => { res.statusCode = code; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(s); };
async function readBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== '') return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  return new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > 400000) { req.destroy(); no(new HttpError(413, 'Request too large.')); } }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(new HttpError(400, 'Invalid JSON.')); } }); });
}
const same = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
function adminKey() { return process.env.ADMIN_KEY || (process.env.VERCEL ? null : 'aiesec'); } // no default key in production
function isAdmin(req) { const k = adminKey(); return !!k && same(req.headers['x-admin-key'] || '', k); }
const page = (t, m, ok) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${t}</title><body style="font-family:Inter,system-ui,sans-serif;background:#f7f9ff;display:grid;place-items:center;min-height:100vh;margin:0"><div style="background:#fff;padding:40px;border-radius:16px;max-width:440px;margin:16px;box-shadow:0 1px 8px #0001"><div style="width:44px;height:44px;border-radius:10px;background:${ok ? '#005bb2' : '#d34029'};color:#fff;display:grid;place-items:center;font-weight:800;margin-bottom:16px">${ok ? '✓' : '!'}</div><h1 style="font-size:22px;margin:0 0 8px;color:#0f1d29">${t}</h1><p style="color:#414754;line-height:1.5;margin:0 0 20px">${m}</p><a href="https://pfe.book.aiesec.org.tn" style="color:#005bb2;font-weight:600">Explore PFE opportunities</a></div>`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = async function handler(req, res) {
  const u = new URL(req.url, 'http://x'), p = u.pathname.replace(/\/+$/, '') || '/', q = u.searchParams, M = req.method;
  try {
    await db.ready();
    // ---- public ----
    if (M === 'GET' && p === '/verify') {
      const r = await core.verify(q.get('token'));
      if (r.state === 'ok') return html(res, 200, page('Email confirmed', `Thanks, ${esc(r.ep.first_name)}. ${r.member ? esc(r.member.name) + ' from our team' : 'Our team'} will contact you within 24 hours. Reference ${esc(r.ep.ref)}.`, true));
      if (r.state === 'already') return html(res, 200, page('Already confirmed', `Your application ${esc(r.ep.ref)} is already with our team.`, true));
      if (r.state === 'expired') return html(res, 410, page('Link expired', 'This link is older than 48 hours. Submit the form again with the same email to get a new link.', false));
      return html(res, 404, page('Link not valid', 'This confirmation link is not valid. Apply again to get a new one.', false));
    }
    if (M === 'GET' && /^\/nms\/[a-f0-9]+$/.test(p)) {
      const r = await nms.confirmByToken(p.slice(5));
      if (r.state === 'ok') return html(res, 200, page('Thank you', `Thank you, ${esc(r.name.split(' ')[0])}. We noted that you finished the ${esc(r.title)}. You will not get more reminders about it.`, true));
      if (r.state === 'already') return html(res, 200, page('Already noted', `We already have you down as finished with the ${esc(r.title)}. Thank you.`, true));
      return html(res, 404, page('Link not valid', 'This link is not valid. Ask your Executive Board for a new one.', false));
    }
    if (M === 'GET' && p === '/api/public/config') return json(res, 200, await core.publicConfig());
    if (M === 'POST' && p === '/api/register') {
      const b = await readBody(req); if (b.website) return json(res, 200, { ok: true }); // honeypot
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      return json(res, 201, await core.register(b, ip));
    }
    // ---- cron (Vercel sends Authorization: Bearer CRON_SECRET) ----
    if (p === '/api/cron/daily') {
      const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!(process.env.CRON_SECRET && bearer && same(bearer, process.env.CRON_SECRET)) && !isAdmin(req)) return json(res, 401, { error: 'Not allowed.' });
      return json(res, 200, { ran: await core.runDaily() });
    }
    // ---- admin ----
    if (!p.startsWith('/api/')) return json(res, 404, { error: 'Not found.' });
    if (!adminKey()) return json(res, 503, { error: 'Set the ADMIN_KEY environment variable in Vercel to enable the dashboard.' });
    if (!isAdmin(req)) return json(res, 401, { error: 'Admin key required.' });
    const id = n => { const v = parseInt(p.split('/')[n]); if (!v) throw new HttpError(400, 'Bad id.'); return v; };
    const seg = p.split('/'); // ['', 'api', 'eps', '5', 'status']
    const body = () => readBody(req), flag = k => q.get(k) === '1';

    if (M === 'GET' && p === '/api/meta') return json(res, 200, core.constants);
    if (M === 'GET' && p === '/api/stats') return json(res, 200, await core.stats({ mode: ['guided', 'online'].includes(q.get('mode')) ? q.get('mode') : '' }));
    if (M === 'POST' && p === '/api/eps/add') return json(res, 201, await core.addApplicant(await body()));
    if (M === 'POST' && p === '/api/eps/import') return json(res, 200, await core.importApplicants((await body()).rows));
    if (M === 'GET' && p === '/api/eps') return json(res, 200, await core.listEps());
    if (M === 'POST' && p === '/api/eps/assign') { const b = await body(); return json(res, 200, await core.assignMany(b.ids, b.member_id === undefined ? undefined : b.member_id, { notify: b.notify })); }
    if (seg[2] === 'eps' && seg[3]) {
      const n = id(3);
      if (M === 'GET' && !seg[4]) return json(res, 200, await core.getEp(n));
      if (M === 'POST' && seg[4] === 'match') { const b = await body(); return json(res, 200, await core.matchEp(n, { anyProduct: !!b.anyProduct, filters: b.filters })); }
      if (M === 'GET' && seg[4] === 'match') return json(res, 200, await core.matchEp(n, { anyProduct: flag('any') }));
      if (M === 'POST') { const b = await body();
        if (seg[4] === 'status') await core.setStatus(n, b.status); else if (seg[4] === 'reassign') await core.reassign(n, b.member_id); else if (seg[4] === 'resend') await core.resend(n);
        else if (seg[4] === 'cv') await core.setCv(n, b.text); else if (seg[4] === 'account') await core.setAccount(n, b.value); else return json(res, 404, { error: 'Not found.' });
        return json(res, 200, { ok: true }); }
    }
    if (M === 'POST' && p === '/api/opps/preview') { const r = await aiesec.preview(await body()); return json(res, 200, { ...r, existing: await core.oppByLink(r.url) }); }
    if (p === '/api/opps') { if (M === 'GET') return json(res, 200, await core.listOpps()); if (M === 'POST') return json(res, 201, await core.createOpp(await body())); }
    if (M === 'POST' && p === '/api/opps/import') return json(res, 200, await core.importOpps((await body()).rows));
    if (seg[2] === 'opps' && seg[3]) {
      const n = id(3);
      if (M === 'GET' && seg[4] === 'match') return json(res, 200, await core.matchOpp(n, { scope: q.get('scope') === 'all' ? 'all' : 'active', anyProduct: flag('any'), min: q.get('min') }));
      if (M === 'POST' && !seg[4]) { await core.updateOpp(n, await body()); return json(res, 200, { ok: true }); }
      if (M === 'DELETE' && !seg[4]) { await core.deleteOpp(n); return json(res, 200, { ok: true }); }
    }
    if (M === 'POST' && p === '/api/match/profile') { const b = await body(); return json(res, 200, await core.matchProfile(b, { anyProduct: !!b.anyProduct })); }
    if (M === 'POST' && p === '/api/applications') { const b = await body(); return json(res, 200, await core.propose(+b.ep_id, +b.opp_id, b.score)); }
    if (M === 'POST' && seg[2] === 'applications' && seg[4] === 'status') { await core.setApplication(id(3), (await body()).status); return json(res, 200, { ok: true }); }
    if (M === 'GET' && p === '/api/team') return json(res, 200, await core.team());
    if (M === 'POST' && p === '/api/team/member') return json(res, 201, await core.addMember(await body()));
    if (M === 'POST' && p === '/api/team/import') { const b = await body(); return json(res, 200, await core.importMembers(b.rows, !!b.pause_existing)); }
    if (M === 'POST' && seg[2] === 'team' && seg[3] === 'member' && seg[4]) { await core.updateMember(id(4), await body()); return json(res, 200, { ok: true }); }
    if (M === 'POST' && seg[2] === 'team' && seg[3] === 'dept' && seg[4] && seg[5] === 'mode') { await core.setAssignMode(seg[4], (await body()).mode); return json(res, 200, { ok: true }); }
    if (M === 'POST' && seg[2] === 'team' && seg[3] === 'dept' && seg[4]) { await core.updateDept(seg[4], (await body()).email); return json(res, 200, { ok: true }); }
    if (p === '/api/links') { if (M === 'GET') return json(res, 200, { items: await links.list(), categories: links.CATEGORIES }); if (M === 'POST') return json(res, 201, await links.add(await body())); }
    if (seg[2] === 'links' && seg[3]) { if (M === 'POST') { await links.update(id(3), await body()); return json(res, 200, { ok: true }); } if (M === 'DELETE') { await links.remove(id(3)); return json(res, 200, { ok: true }); } }
    // TM Corner
    if (p.startsWith('/api/tm/')) {
      if (M === 'GET' && p === '/api/tm/overview') return json(res, 200, { ...await tm.overview(), constants: tm.constants, nms: await nms.openSummary() });
      if (M === 'GET' && p === '/api/tm/members') return json(res, 200, await tm.listMembers());
      if (M === 'POST' && p === '/api/tm/members') return json(res, 201, await tm.addLcMember(await body()));
      if (M === 'POST' && p === '/api/tm/members/import') return json(res, 200, await tm.importLcMembers((await body()).rows));
      if (seg[3] === 'members' && seg[4]) {
        if (M === 'POST' && !seg[5]) { await tm.updateLcMember(id(4), await body()); return json(res, 200, { ok: true }); }
        if (M === 'DELETE' && !seg[5]) { await tm.deleteLcMember(id(4)); return json(res, 200, { ok: true }); }
        if (seg[5] === 'reviews' && M === 'GET') return json(res, 200, await tm.listReviews(id(4)));
        if (seg[5] === 'reviews' && M === 'POST') return json(res, 201, await tm.addReview(id(4), await body()));
      }
      if (M === 'DELETE' && seg[3] === 'reviews' && seg[4]) { await tm.deleteReview(id(4)); return json(res, 200, { ok: true }); }
      if (M === 'GET' && p === '/api/tm/nms') return json(res, 200, { surveys: await nms.listSurveys(), intro: nms.DEFAULT_INTRO });
      if (M === 'POST' && p === '/api/tm/nms') return json(res, 201, await nms.createSurvey(await body()));
      if (M === 'POST' && p === '/api/tm/announce') return json(res, 200, await nms.announce(await body()));
      if (seg[3] === 'nms' && seg[4]) {
        if (M === 'GET' && !seg[5]) return json(res, 200, await nms.surveyDetail(id(4)));
        if (M === 'DELETE' && !seg[5]) { await nms.deleteSurvey(id(4)); return json(res, 200, { ok: true }); }
        if (M === 'POST' && seg[5] === 'done') { const b = await body(); return json(res, 200, await nms.markDone(id(4), b.ids, 'manual', b.done !== false)); }
        if (M === 'POST' && seg[5] === 'import') return json(res, 200, await nms.importDone(id(4), (await body()).text));
        if (M === 'POST' && seg[5] === 'remind') return json(res, 200, await nms.remindNow(id(4)));
        if (M === 'POST' && seg[5] === 'status') return json(res, 200, await nms.setSurveyStatus(id(4), (await body()).status));
      }
      if (M === 'GET' && p === '/api/tm/activities') return json(res, 200, await tm.listActivities());
      if (M === 'POST' && p === '/api/tm/activities') return json(res, 201, await tm.declareActivity(await body()));
      if (seg[3] === 'activities' && seg[4]) {
        if (M === 'GET' && !seg[5]) return json(res, 200, await tm.activityDetail(id(4)));
        if (M === 'POST' && !seg[5]) return json(res, 200, await tm.updateActivity(id(4), await body()));
        if (M === 'DELETE' && !seg[5]) { await tm.deleteActivity(id(4)); return json(res, 200, { ok: true }); }
        if (M === 'POST' && seg[5] === 'attendance') return json(res, 200, await tm.setAttendance(id(4), (await body()).statuses));
      }
    }
    // Calendar
    if (p.startsWith('/api/cal/')) {
      if (M === 'GET' && p === '/api/cal/events') return json(res, 200, await cal.listEvents(q.get('from'), q.get('to')));
      if (M === 'POST' && p === '/api/cal/events') return json(res, 201, await cal.createEvent(await body()));
      if (seg[3] === 'events' && seg[4] && M === 'POST') return json(res, 200, await cal.updateEvent(id(4), await body()));
      if (seg[3] === 'events' && seg[4] && M === 'DELETE') return json(res, 200, await cal.deleteEvent(id(4)));
      if (M === 'POST' && p === '/api/cal/test') return json(res, 200, await cal.diagnose());
      if (M === 'GET' && p === '/api/cal/status') return json(res, 200, await cal.status());
      if (M === 'POST' && p === '/api/cal/sync') { const r = await cal.sync({ ifOlderThan: (await body()).ifOlderThan }); return json(res, 200, { ...r, status: await cal.status() }); }
    }
    if (p === '/api/demo') { const demo = require('../lib/demo'); if (M === 'GET') return json(res, 200, { loaded: await demo.hasDemo() }); if (M === 'POST') return json(res, 200, await demo.load(await body())); if (M === 'DELETE') return json(res, 200, await demo.clear()); }
    if (M === 'GET' && p === '/api/automations') return json(res, 200, await core.automationsInfo());
    if (M === 'POST' && seg[2] === 'automations' && seg[4] === 'run') return json(res, 200, await core.runAutomation(seg[3], true));
    if (M === 'GET' && p === '/api/outbox') return json(res, 200, await core.outbox());
    return json(res, 404, { error: 'Not found.' });
  } catch (err) {
    if (err instanceof HttpError) return json(res, err.code, { error: err.message, ...(err.extra || {}) });
    console.error(err); return json(res, 500, { error: 'Something went wrong. Try again.' });
  }
};
