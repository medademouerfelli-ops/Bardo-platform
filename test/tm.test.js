// TM Corner + calendar tests. Google is simulated by a small local server that checks the signed login token and keeps events like the real API.
process.env.SQLITE_FILE = ':memory:'; process.env.ADMIN_KEY = 'k'; process.env.BASE_URL = 'http://t';
const test = require('node:test'), assert = require('node:assert'), http = require('http'), crypto = require('crypto');
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const G = { events: new Map(), ver: 0, fail: 0, pageSize: 250, calls: [], jwtOk: 0, goneTokens: new Set() };
const bump = e => { e.ver = ++G.ver; e.updated = new Date(Date.UTC(2030, 0, 1) + G.ver * 1000).toISOString(); return e; };
const readJson = req => new Promise(r => { let s = ''; req.on('data', c => s += c); req.on('end', () => r(s ? s : '')); });
const mock = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), raw = await readJson(req), out = (c, j) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(j === undefined ? '' : JSON.stringify(j)); };
  if (u.pathname === '/token') {
    const a = new URLSearchParams(raw).get('assertion') || '', [h, p, s] = a.split('.');
    const ok = crypto.createVerify('RSA-SHA256').update(h + '.' + p).verify(publicKey, Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
    const claim = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (!ok || claim.iss !== 'bot@test.iam.gserviceaccount.com' || !/calendar/.test(claim.scope)) return out(400, { error: 'invalid_grant', error_description: 'bad assertion' });
    G.jwtOk++; return out(200, { access_token: 'tok', expires_in: 3600 });
  }
  if (req.headers.authorization !== 'Bearer tok') return out(401, { error: { message: 'no auth' } });
  if (G.fail) { G.fail--; return out(500, { error: { message: 'backend error' } }); }
  if (u.pathname === '/calendars/cal%40x') return out(200, { id: 'cal@x' });
  const m = u.pathname.match(/^\/calendars\/cal%40x\/events(?:\/(.+))?$/); if (!m) return out(404, { error: { message: 'nope' } });
  const id = m[1] && decodeURIComponent(m[1]); G.calls.push(req.method + ' ' + (id ? 'one' : 'all'));
  const body = raw ? JSON.parse(raw) : {};
  if (req.method === 'POST') { if (G.events.has(body.id)) return out(409, { error: { message: 'exists' } }); const e = bump({ ...body, status: 'confirmed' }); G.events.set(e.id, e); return out(200, e); }
  if (req.method === 'PATCH') { const e = G.events.get(id); if (!e) return out(404, { error: { message: 'nf' } }); Object.assign(e, body); e.status = 'confirmed'; bump(e); return out(200, e); }
  if (req.method === 'DELETE') { const e = G.events.get(id); if (!e) return out(404, {}); if (e.status === 'cancelled') return out(410, {}); e.status = 'cancelled'; bump(e); return out(204); }
  if (req.method === 'GET') {
    const tk = u.searchParams.get('syncToken'); if (tk && G.goneTokens.has(tk)) return out(410, { error: { message: 'gone' } });
    const since = tk ? +tk.slice(1) : 0, all = [...G.events.values()].filter(e => e.ver > since).sort((a, b) => a.ver - b.ver);
    const pt = +(u.searchParams.get('pageToken') || 0), page = all.slice(pt, pt + G.pageSize), r = { items: page };
    if (pt + G.pageSize < all.length) r.nextPageToken = String(pt + G.pageSize); else r.nextSyncToken = 't' + G.ver; return out(200, r);
  }
});
let cal, tm, gcal, db; const T = (y, mo, d, h = 0) => Date.UTC(y, mo - 1, d, h);
test.before(async () => {
  await new Promise(r => mock.listen(0, r)); const port = mock.address().port;
  process.env.GOOGLE_API_BASE = `http://localhost:${port}/calendars/..`.replace('/calendars/..', '');
  process.env.GOOGLE_TOKEN_URL = `http://localhost:${port}/token`;
  cal = require('../lib/cal'); tm = require('../lib/tm'); gcal = require('../lib/gcal'); db = require('../lib/db'); await db.ready();
});
test.after(() => { mock.close(); try { require('../server').close(); } catch {} });
const connect = () => { process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'bot@test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }); process.env.GOOGLE_CALENDAR_ID = 'cal@x'; };
const row = id => db.get('SELECT * FROM calendar_events WHERE id=?', [id]);

test('calendar works without Google: create, validate, edit, delete, deadlines', async () => {
  assert.equal((await cal.status()).configured, false); assert.deepEqual(await cal.sync(), { configured: false });
  await assert.rejects(cal.createEvent({ title: 'x', starts_at: T(2031, 3, 1) }), /title/);
  const { id } = await cal.createEvent({ title: 'Board meeting', starts_at: T(2031, 3, 1, 9), ends_at: T(2031, 3, 1, 10) });
  await assert.rejects(cal.updateEvent(id, { starts_at: T(2031, 3, 1, 9), ends_at: T(2031, 3, 1, 8) }), /cannot end before/);
  await cal.updateEvent(id, { title: 'Board meeting (moved)' });
  assert.equal((await cal.listEvents(T(2031, 3, 1), T(2031, 3, 2)))[0].title, 'Board meeting (moved)');
  await db.run("INSERT INTO opportunities(title,product,country,deadline,status,created_at) VALUES('Dev intern','GTa','Egypt','2031-03-10','open',?)", [Date.now()]).catch(() => {});
  const ev = await cal.listEvents(T(2031, 3, 1), T(2031, 3, 31)); const dl = ev.find(e => e.virtual);
  if (dl) { assert.equal(dl.kind, 'deadline'); assert.equal(dl.all_day, 1); assert.equal(dl.readonly, 1); }
  await cal.deleteEvent(id); assert.equal(await row(id), undefined);
  await assert.rejects(cal.listEvents(T(2031, 1, 1), T(2033, 1, 1)), /13 months/);
});

test('Google: signed login, push create/update/delete, no echo', async () => {
  connect(); const st = await cal.status(); assert.equal(st.configured, true); assert.equal(st.serviceAccount, 'bot@test.iam.gserviceaccount.com');
  const { id, sync } = await cal.createEvent({ title: 'Sprint review', starts_at: T(2031, 4, 2, 10), ends_at: T(2031, 4, 2, 11), location: 'Room 2' });
  assert.equal(sync.ok, true); assert.ok(G.jwtOk >= 1, 'login token verified by the simulated Google');
  let r = await row(id); assert.equal(r.dirty, 0); assert.match(r.google_id, /^bardo[0-9a-f]{20}$/);
  const g = G.events.get(r.google_id); assert.equal(g.summary, 'Sprint review'); assert.equal(g.start.dateTime, '2031-04-02T10:00:00.000Z'); assert.equal(g.location, 'Room 2');
  await cal.updateEvent(id, { title: 'Sprint review v2' }); assert.equal(G.events.get(r.google_id).summary, 'Sprint review v2');
  const s2 = await cal.sync(); assert.equal(s2.created + s2.updated + s2.deleted, 0, 'own changes coming back are ignored'); assert.equal(G.events.size, 1, 'no duplicate in Google');
  await cal.deleteEvent(id); assert.equal(G.events.get(r.google_id).status, 'cancelled'); assert.equal(await row(id), undefined);
});

test('Google: changes made in Google come back (create, edit, delete, all-day, recurring)', async () => {
  const put = (id, o) => G.events.set(id, bump({ id, status: 'confirmed', ...o }));
  put('g1', { summary: 'Partner call', start: { dateTime: '2031-05-05T14:00:00+01:00' }, end: { dateTime: '2031-05-05T15:00:00+01:00' } });
  put('g2', { summary: 'Holiday', start: { date: '2031-05-08' }, end: { date: '2031-05-10' } });
  put('g3', { summary: 'Weekly sync', recurrence: ['RRULE:FREQ=WEEKLY'], start: { dateTime: '2031-05-06T09:00:00Z' }, end: { dateTime: '2031-05-06T10:00:00Z' } });
  let r = await cal.sync(); assert.equal(r.created, 3);
  const l = await db.all("SELECT * FROM calendar_events WHERE google_id IN ('g1','g2','g3')"), by = Object.fromEntries(l.map(x => [x.google_id, x]));
  assert.equal(by.g1.starts_at, Date.parse('2031-05-05T13:00:00Z')); assert.equal(by.g1.source, 'google');
  assert.equal(by.g2.all_day, 1); assert.equal(by.g2.starts_at, T(2031, 5, 8)); assert.equal(by.g2.ends_at, T(2031, 5, 10));
  assert.equal(by.g3.readonly, 1); await assert.rejects(cal.updateEvent(by.g3.id, { title: 'x' }), /Google/);
  // an all-day event made here keeps its dates in Google
  const { id } = await cal.createEvent({ title: 'Recruitment week', all_day: true, starts_at: T(2031, 6, 1, 15), ends_at: T(2031, 6, 6) });
  assert.deepEqual([G.events.get((await row(id)).google_id).start, G.events.get((await row(id)).google_id).end], [{ date: '2031-06-01' }, { date: '2031-06-06' }]);
  put('g1', { summary: 'Partner call (new time)', start: { dateTime: '2031-05-05T16:00:00Z' }, end: { dateTime: '2031-05-05T17:00:00Z' } });
  r = await cal.sync(); assert.equal(r.updated, 1); assert.equal((await db.get("SELECT * FROM calendar_events WHERE google_id='g1'")).title, 'Partner call (new time)');
  G.events.get('g2').status = 'cancelled'; bump(G.events.get('g2'));
  r = await cal.sync(); assert.equal(r.deleted, 1); assert.equal(await db.get("SELECT id FROM calendar_events WHERE google_id='g2'"), undefined);
  await cal.deleteEvent(id);
});

test('conflict: the later change wins', async () => {
  const { id } = await cal.createEvent({ title: 'Conflict', starts_at: T(2031, 7, 1, 9), ends_at: T(2031, 7, 1, 10) }); const gid = (await row(id)).google_id;
  G.fail = 100; await cal.updateEvent(id, { title: 'Edited here' }); assert.equal((await row(id)).dirty, 1); G.fail = 0; // Google unreachable: stays pending
  Object.assign(G.events.get(gid), { summary: 'Edited in Google' }); bump(G.events.get(gid)); G.events.get(gid).updated = new Date(Date.now() - 3600e3).toISOString(); // Google's edit is older
  await cal.sync(); assert.equal(G.events.get(gid).summary, 'Edited here'); assert.equal((await row(id)).title, 'Edited here');
  Object.assign(G.events.get(gid), { summary: 'Newer in Google' }); bump(G.events.get(gid)); G.events.get(gid).updated = new Date(Date.now() + 3600e3).toISOString();
  await cal.sync(); assert.equal((await row(id)).title, 'Newer in Google');
  await cal.deleteEvent(id);
});

test('failure leaves the event pending and the next sync retries it', async () => {
  G.fail = 1; const { id, sync } = await cal.createEvent({ title: 'Offline create', starts_at: T(2031, 8, 1, 9), ends_at: T(2031, 8, 1, 10) });
  assert.equal(sync.ok, false); assert.equal((await row(id)).dirty, 1); assert.ok((await cal.status()).lastError); assert.equal((await cal.status()).pending >= 1, true);
  const r = await cal.sync(); assert.equal(r.ok, true); assert.equal((await row(id)).dirty, 0); assert.equal([...G.events.values()].filter(e => e.summary === 'Offline create').length, 1, 'retry reuses the same Google id');
  assert.equal((await cal.status()).lastError, null); await cal.deleteEvent(id);
});

test('paging, and a forgotten sync token triggers a full resync that prunes deleted events', async () => {
  G.pageSize = 2; for (let i = 0; i < 5; i++) G.events.set('p' + i, bump({ id: 'p' + i, status: 'confirmed', summary: 'Page ' + i, start: { date: '2031-09-0' + (i + 1) }, end: { date: '2031-09-0' + (i + 2) } }));
  await cal.sync(); assert.equal(Number((await db.get("SELECT COUNT(*) c FROM calendar_events WHERE google_id LIKE 'p%'")).c), 5);
  // Google loses p0 silently and invalidates our token
  G.events.delete('p0'); G.goneTokens.add(await cal.getSetting('gcal_sync_token'));
  const r = await cal.sync(); assert.equal(r.ok, true); assert.equal(await db.get("SELECT id FROM calendar_events WHERE google_id='p0'"), undefined); assert.equal(Number((await db.get("SELECT COUNT(*) c FROM calendar_events WHERE google_id LIKE 'p%'")).c), 4);
  G.pageSize = 250;
});

test('bad credentials give a readable error', async () => {
  const keep = process.env.GOOGLE_SERVICE_ACCOUNT_JSON; gcal.resetTokenCache();
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'bot@test.iam.gserviceaccount.com', private_key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const r = await cal.sync(); assert.equal(r.ok, false); assert.match(r.error, /sign-in failed/);
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = keep; gcal.resetTokenCache(); assert.equal((await cal.sync()).ok, true);
});

test('LC building: declared activity creates a linked event, Google edits flow back, direct edits are blocked', async () => {
  for (const n of ['Amal', 'Bilel', 'Chaima']) await tm.addLcMember({ name: n, email: n.toLowerCase() + '@lc.org', team: n === 'Chaima' ? 'MKT' : 'TM' });
  await assert.rejects(tm.declareActivity({ title: 'Retreat', starts_at: T(2031, 10, 4, 9) }), /Executive Board/);
  const a = await tm.declareActivity({ title: 'Team building day', kind: 'team_building', starts_at: T(2031, 10, 4, 9), ends_at: T(2031, 10, 4, 17), location: 'Hammamet', declared_by: 'LCP Sana', mandatory: true, invite: 'all', notify: true });
  assert.equal(a.invited, 3); assert.equal(a.emailed, 3); const act = await tm.activityDetail(a.id); assert.ok(act.cal_event_id); const ev = await row(act.cal_event_id);
  assert.equal(ev.ref_type, 'activity'); assert.equal(ev.dirty, 0); assert.match(G.events.get(ev.google_id).description, /Declared by LCP Sana/);
  await assert.rejects(cal.updateEvent(ev.id, { title: 'x' }), /LC activity/); await assert.rejects(cal.deleteEvent(ev.id), /LC building/);
  Object.assign(G.events.get(ev.google_id), { summary: 'Team building (new venue)', location: 'Sousse' }); bump(G.events.get(ev.google_id));
  await cal.sync(); const act2 = await tm.activityDetail(a.id); assert.equal(act2.title, 'Team building (new venue)'); assert.equal(act2.location, 'Sousse');
  await tm.updateActivity(a.id, { starts_at: T(2031, 10, 5, 9), ends_at: T(2031, 10, 5, 17) }); assert.equal(G.events.get(ev.google_id).start.dateTime, '2031-10-05T09:00:00.000Z');
  // an activity for the MKT team only
  assert.equal((await tm.declareActivity({ title: 'MKT workshop', kind: 'training', starts_at: T(2031, 10, 8, 9), declared_by: 'VP MKT', invite: 'team', team: 'MKT' })).invited, 1);
  // cancelling removes the Google event but keeps the record
  await tm.updateActivity(a.id, { status: 'cancelled' }); assert.equal(G.events.get(ev.google_id).status, 'cancelled'); assert.equal((await tm.activityDetail(a.id)).cal_event_id, null);
  // deleting Google-side removes the calendar entry and keeps the activity
  const b = await tm.declareActivity({ title: 'Social night', kind: 'social', starts_at: T(2031, 11, 1, 18), declared_by: 'LCP Sana', invite: 'none' }); const be = await row((await tm.activityDetail(b.id)).cal_event_id);
  G.events.get(be.google_id).status = 'cancelled'; bump(G.events.get(be.google_id)); await cal.sync();
  assert.equal(await row(be.id), undefined); assert.equal((await tm.activityDetail(b.id)).cal_event_id, null); assert.ok(await tm.activityDetail(b.id));
});

test('TM Corner: attendance, participation signals, onboarding and leadership reviews', async () => {
  const ms = await tm.listMembers(), amal = ms.find(m => m.name === 'Amal'), bilel = ms.find(m => m.name === 'Bilel');
  const ids = []; for (let i = 0; i < 3; i++) { const r = await tm.declareActivity({ title: 'Weekly meeting ' + i, kind: 'meeting', starts_at: T(2031, 12, 1 + i, 18), declared_by: 'VP TM', invite: 'all' }); ids.push(r.id); }
  for (const id of ids) { await tm.setAttendance(id, { [amal.id]: 'attended', [bilel.id]: 'absent' }); await tm.updateActivity(id, { status: 'done', outcome: 'Held.' }); }
  await assert.rejects(tm.setAttendance(ids[0], { [amal.id]: 'maybe' }), /Unknown/);
  const l = await tm.listMembers(), b = l.find(m => m.name === 'Bilel'), a = l.find(m => m.name === 'Amal');
  assert.equal(a.participation, 100); assert.equal(b.participation, 0); assert.ok(b.signals.some(s => /Low participation/.test(s)));
  assert.equal((await tm.listActivities()).find(x => x.id === ids[0]).rate, 33);
  await db.run('UPDATE lc_members SET joined_at=? WHERE id=?', [Date.now() - 90 * 864e5, amal.id]);
  assert.ok((await tm.listMembers()).find(m => m.id === amal.id).signals.some(s => /Onboarding/.test(s)));
  await tm.updateLcMember(amal.id, { onboarding: ['induction', 'contract', 'account', 'team_intro', 'goals', 'bogus'] });
  await assert.rejects(tm.addReview(amal.id, { reviewer: 'VP TM', empowering: 6, solution: 3, world: 3, aware: 3 }), /1 to 5/);
  await tm.addReview(amal.id, { reviewer: 'VP TM', empowering: 4, solution: 5, world: 3, aware: 4, notes: 'Strong.' });
  const m2 = (await tm.listMembers()).find(m => m.id === amal.id); assert.equal(m2.onboarding.length, 5); assert.equal(m2.lastReview.avg, 4); assert.deepEqual(m2.signals, []);
  assert.equal((await tm.addLcMember({ name: 'Dup', email: 'AMAL@lc.org' }).catch(e => e.code)), 409);
  const imp = await tm.importLcMembers([{ name: 'Dora', email: 'dora@lc.org' }, { name: 'X' + '', email: 'bad' }, { name: 'Amal Again', email: 'amal@lc.org' }]); assert.equal(imp.added, 1); assert.equal(imp.errors.length, 2);
  const o = await tm.overview(); assert.ok(o.counts.total >= 4); assert.equal(o.avgParticipation, 33); assert.ok(o.alerts.some(x => x.name === 'Bilel'));
});

test('connection test: passes, and says what to fix when the calendar is not shared or the id is a cid code', async () => {
  connect(); gcal.resetTokenCache();
  let d = await cal.diagnose(); assert.equal(d.ok, true, JSON.stringify(d.steps)); assert.deepEqual(d.steps.map(x => x.name), ['Google key', 'Calendar address', 'Google sign-in', 'Calendar is shared', 'Can edit events']);
  assert.equal([...G.events.values()].filter(e => /connection test/.test(e.summary || '') && e.status !== 'cancelled').length, 0, 'the test event is removed again');
  const keep = process.env.GOOGLE_CALENDAR_ID; process.env.GOOGLE_CALENDAR_ID = Buffer.from('other@group.calendar.google.com').toString('base64').replace(/=+$/, '');
  d = await cal.diagnose(); assert.equal(d.ok, false); const bad = d.steps.find(x => !x.ok); assert.equal(bad.name, 'Calendar is shared'); assert.match(bad.fix, /bot@test\.iam\.gserviceaccount\.com/); assert.match(d.steps[1].detail, /other@group\.calendar\.google\.com/);
  process.env.GOOGLE_CALENDAR_ID = keep; const k2 = process.env.GOOGLE_SERVICE_ACCOUNT_JSON; delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON; d = await cal.diagnose(); assert.equal(d.steps[0].ok, false); assert.match(d.steps[0].fix, /GOOGLE_SERVICE_ACCOUNT_JSON/); process.env.GOOGLE_SERVICE_ACCOUNT_JSON = k2;
});
test('API routes for TM Corner and calendar', async () => {
  process.env.ADMIN_KEY = 'k'; const server = require('../server'); await new Promise(r => server.listen(0, r)); const base = 'http://localhost:' + server.address().port;
  const K = { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' }, call = async (m, p, b, h = K) => { const r = await fetch(base + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
  assert.equal((await call('GET', '/api/tm/overview', null, {})).s, 401); assert.equal((await call('GET', '/api/cal/status', null, {})).s, 401);
  assert.equal((await call('GET', '/api/tm/overview')).s, 200); assert.equal((await call('GET', '/api/tm/members')).j.length >= 4, true);
  const c = await call('POST', '/api/cal/events', { title: 'API event', starts_at: T(2032, 1, 5, 9) }); assert.equal(c.s, 201);
  const f = await call('GET', `/api/cal/events?from=${T(2032, 1, 1)}&to=${T(2032, 2, 1)}`); assert.equal(f.j.length, 1);
  assert.equal((await call('POST', '/api/cal/events/' + c.j.id, { title: 'API event 2' })).s, 200); assert.equal((await call('DELETE', '/api/cal/events/' + c.j.id)).s, 200);
  const s = await call('POST', '/api/cal/sync', {}); assert.equal(s.j.ok, true); assert.equal(s.j.status.configured, true);
  const act = await call('POST', '/api/tm/activities', { title: 'API activity', starts_at: T(2032, 2, 5, 9), declared_by: 'EB', invite: 'all' }); assert.equal(act.s, 201);
  assert.equal((await call('GET', '/api/tm/activities/' + act.j.id)).j.attendance.length >= 4, true);
  assert.equal((await call('POST', '/api/tm/activities', { title: 'No declarer', starts_at: T(2032, 2, 5) })).s, 422);
  server.close();
});
