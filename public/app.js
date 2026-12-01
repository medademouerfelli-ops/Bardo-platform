'use strict';
// Bardo dashboard, part 1: core, dashboard, attraction, pipeline, applicant drawer
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: k => { try { return sessionStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { sessionStorage.setItem(k, v) } catch {} } };
let KEY = store.get('bardo_key') || '', S = null, EPS = [], OPPS = [], TEAM = { departments: [], members: [] }, cur = 'dash';
const V = {}, A = {}, SEL = new Set();
const NAV = [['dash', 'Dashboard', 'dashboard'], ['attraction', 'Attraction', 'campaign'], ['pipeline', 'Pipeline', 'groups'], ['opps', 'Opportunities', 'work'], ['matching', 'Matching', 'join_inner'], ['tm', 'TM Corner', 'diversity_3'], ['links', 'Links', 'link'], ['team', 'Teams', 'account_tree'], ['auto', 'Automations', 'bolt'], ['mail', 'Email outbox', 'outbox']];
const LABEL = { pending_email: 'Awaiting email', assigned: 'Assigned', contacted: 'Contacted', applied: 'Applied', interview: 'Interview', matched: 'Matched', approved: 'Approved', realized: 'Realized', rejected: 'Rejected', expired: 'Link expired' };
const TONE = { pending_email: 'bg-amber-100 text-amber-900', assigned: 'bg-primary-fixed text-on-primary-fixed', contacted: 'bg-sky-100 text-sky-900', applied: 'bg-indigo-100 text-indigo-900', interview: 'bg-violet-100 text-violet-900', matched: 'bg-purple-100 text-purple-900', approved: 'bg-emerald-100 text-emerald-900', realized: 'bg-emerald-600 text-white', rejected: 'bg-red-100 text-red-900', expired: 'bg-gray-200 text-gray-700' };
const PRODUCT = { GV: 'Volunteer', GTe: 'Teacher', GTa: 'Professional' };
const pct = n => Math.round((n || 0) * 100) + '%';
const num = n => n == null ? '—' : Number.isInteger(n) ? n : n.toFixed(1);
const ago = t => { if (!t) return '—'; const h = (Date.now() - t) / 36e5; return h < 1 ? Math.max(1, Math.round(h * 60)) + ' min' : h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' d' };
const fmtD = s => s ? new Date(s).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const pill = (t, cls) => `<span class="pill ${cls}">${esc(t)}</span>`;
const stPill = s => pill(LABEL[s] || s, TONE[s] || '');

async function api(p, o = {}) {
  const r = await fetch(p, { ...o, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': KEY } });
  if (r.status === 401) throw Object.assign(new Error('auth'), { auth: true });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { errors: j.errors });
  return j;
}
const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b || {}) });
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(tt); tt = setTimeout(() => t.classList.add('hidden'), 3200) }
const fail = e => { if (e.auth) return; toast(e.message || 'Something went wrong') };

async function load(quiet) {
  try {
    [S, EPS, OPPS, TEAM] = await Promise.all([api('/api/stats'), api('/api/eps'), api('/api/opps'), api('/api/team')]);
    if (!META.LOGISTICS) { try { META = await api('/api/meta') } catch { /* the lists stay empty; the next refresh tries again */ } }
    $('#gate').style.display = 'none'; $$('.navcount').forEach(x => x.textContent = S.total); $('#updated').textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    render();
  } catch (e) { if (e.auth) { $('#gate').style.display = 'grid'; $('#gate-err').textContent = KEY ? 'That key is not correct. Check it and try again.' : ''; } else if (!quiet) { $('#gate').style.display = 'none'; toast(e.message) } }
}
$('#gate-form').onsubmit = e => { e.preventDefault(); KEY = $('#key').value; store.set('bardo_key', KEY); load() };
$('#refresh').onclick = () => load();
setInterval(() => { if (KEY && !document.hidden && !$('#drawer').classList.contains('on') && !$('#dlg').open && !['matching', 'tm'].includes(cur)) load(true) }, 45000);
const navHtml = ([v, n, ic]) => `<a data-v="${v}" tabindex="0"${v === cur ? ' class="on"' : ''}><span class="ms">${ic}</span>${v === 'pipeline' ? `<span class="flex-1">${n}</span><span class="navcount pill bg-secondary-container text-on-secondary-container">0</span>` : n}</a>`;
$('#nav').innerHTML = NAV.map(navHtml).join(''); $('#mnav').innerHTML = NAV.map(navHtml).join('');
const menu = open => { $('#mmenu').classList.toggle('on', open); $('#mscrim').classList.toggle('hidden', !open); $('#mmenu').setAttribute('aria-hidden', String(!open)); $('#menubtn').setAttribute('aria-expanded', String(open)); document.body.style.overflow = open ? 'hidden' : ''; if (open) { const f = $('#mnav a'); f && f.focus() } };
$('#menubtn').onclick = () => menu(true); $('#mscrim').onclick = () => menu(false); A.closemenu = () => menu(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#mmenu').classList.contains('on')) { menu(false); $('#menubtn').focus() } });
$$('#nav a, #mnav a').forEach(a => { a.onclick = () => { go(a.dataset.v); menu(false) }; a.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(a.dataset.v) } } });
const TAB = [['dash', 'Home', 'dashboard'], ['pipeline', 'Pipeline', 'groups'], ['opps', 'Opps', 'work'], ['tm', 'TM Corner', 'diversity_3']];
$('#tabbar').innerHTML = TAB.map(([v, n, ic]) => `<button data-act="go" data-v="${v}"${v === cur ? ' class="on"' : ''} aria-label="${n}"><span class="ms">${ic}</span>${n}</button>`).join('') + '<button data-act="openmenu" aria-label="More sections"><span class="ms">menu</span>More</button>';
A.openmenu = () => menu(true);
// Label each table cell with its column header so rows can show as cards on phones.
function labelTables() { $$('main table').forEach(t => { const hs = [...t.querySelectorAll('thead th')].map(h => h.textContent.trim()); t.querySelectorAll('tbody tr').forEach(tr => { let named = false; [...tr.children].forEach((td, i) => { if (td.hasAttribute('colspan') || td.dataset.label !== undefined) return; const l = hs[i] || ''; td.dataset.label = l; if (!named && l) { td.classList.add('nm'); named = true; } }); }); }); }
let lblT; new MutationObserver(() => { cancelAnimationFrame(lblT); lblT = requestAnimationFrame(labelTables); }).observe(document.querySelector('main'), { childList: true, subtree: true });
function go(v) { cur = v; $$('#tabbar [data-v]').forEach(x => x.classList.toggle('on', x.dataset.v === v)); $$('#nav a, #mnav a').forEach(x => x.classList.toggle('on', x.dataset.v === v)); $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v)); if (S) render(); window.scrollTo({ top: 0 }) }
function render() { try { V[cur]() } catch (e) { console.error(e); toast('Could not draw this page') } }
document.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && A[a.dataset.act]) { if (!a.hasAttribute('data-pass')) e.preventDefault(); Promise.resolve(A[a.dataset.act](a, e)).catch(fail) } });
A.go = a => { go(a.dataset.v); menu(false) };
$('#scrim').onclick = () => closeEp(); document.addEventListener('keydown', e => { if (e.key === 'Escape') closeEp() });

// ---------- shared pieces ----------
const bar = (name, a, tot, col, extra = '') => `<div><div class="flex justify-between text-sm gap-2"><span class="font-semibold truncate">${esc(name)}</span><span class="shrink-0"><b>${a}</b>${extra ? ` <span class="text-outline text-xs">${extra}</span>` : ''}</span></div><div class="h-2 mt-1 rounded-full bg-surface-container-high overflow-hidden"><div class="h-2 rounded-full ${col}" style="width:${tot ? Math.min(100, a / tot * 100) : 0}%"></div></div></div>`;
const empty = (t, icon = 'inbox') => `<div class="empty"><span class="ms" aria-hidden="true">${icon}</span><p>${t}</p></div>`;
const skeleton = (rows = 4) => `<div class="space-y-3 pt-4" aria-busy="true" aria-label="Loading"><div class="sk" style="height:84px"></div>${Array.from({ length: rows }, () => '<div class="sk" style="height:52px"></div>').join('')}</div>`;
const kpi = (label, val, sub, color) => `<div class="card p-5 relative overflow-hidden"><div class="absolute top-0 left-0 h-1 w-full ${color}"></div><div class="text-xs font-semibold text-secondary">${label}</div><div class="font-display font-extrabold text-4xl tracking-tight mt-2">${val}</div><div class="text-xs text-on-surface-variant mt-1">${sub}</div></div>`;
const head = (t, sub, right = '') => `<div class="flex flex-wrap items-end justify-between gap-3"><div><h1 class="font-display font-extrabold text-2xl sm:text-3xl tracking-tight">${t}</h1>${sub ? `<p class="text-on-surface-variant text-sm mt-1 max-w-3xl">${sub}</p>` : ''}</div>${right}</div>`;
const legend = items => `<div class="flex gap-4 text-xs text-secondary mb-2 flex-wrap">${items.map(([c, t]) => `<span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-sm" style="background:${c}"></span>${t}</span>`).join('')}</div>`;

// ---------- dashboard ----------
V.dash = () => {
  const s = S, k = s.kpis, st = s.status, active = ['assigned', 'contacted', 'applied', 'interview', 'matched', 'approved'].reduce((a, x) => a + (st[x] || 0), 0);
  const wk = k.prevWeek ? `${k.lastWeek >= k.prevWeek ? '+' : ''}${Math.round((k.lastWeek - k.prevWeek) / k.prevWeek * 100)}% vs previous week` : 'first week of data';
  const tone = { bad: 'border-l-tertiary-container bg-tertiary-fixed/50', warn: 'border-l-amber-500 bg-amber-50', good: 'border-l-emerald-600 bg-emerald-50', info: 'border-l-primary bg-surface-container-low' };
  // One list of things to do, most urgent first. Alerts (something is stuck) and decisions (something to plan) share it.
  const RANK = { bad: 0, warn: 1, info: 2, good: 3 };
  const GO = { opps: 'Go to Opportunities', matching: 'Open Matching', pipeline: 'View in Pipeline', attraction: 'See Attraction' };
  const link = (attrs, label) => `<button ${attrs} class="mt-3 self-start text-xs font-bold text-primary hover:underline">${esc(label)}</button>`;
  const card = (tn, title, why, btn) => `<div class="rounded-xl border-l-4 ${tone[tn]} p-4 flex flex-col"><div class="font-semibold text-sm">${esc(title)}</div><div class="text-xs text-on-surface-variant mt-1 flex-1">${esc(why)}</div>${btn}</div>`;
  const items = [
    ...s.alerts.map(a => { const tn = a.level === 'bad' ? 'bad' : a.level === 'warn' ? 'warn' : 'info'; return { r: RANK[tn], html: card(tn, a.title, a.action, a.filter ? link(`data-act="alert" data-f="${a.filter}"`, 'Show these applicants') : a.view ? link(`data-act="go" data-v="${a.view}"`, GO[a.view] || 'Open') : '') }; }),
    ...s.decisions.map(d => ({ r: RANK[d.tone] ?? 2, html: card(d.tone, d.title, d.why, link(`data-act="go" data-v="${d.view}"`, GO[d.view] || 'Open')) })),
  ].sort((x, y) => x.r - y.r);
  const SHOW = 4, grid = 'grid gap-3 md:grid-cols-2 xl:grid-cols-4';
  const todo = items.length
    ? `<div><div class="flex flex-wrap items-baseline justify-between gap-x-4 mb-2"><h2 class="font-display font-bold text-lg">Do next</h2><span class="text-xs text-outline">${items.length} suggestion${items.length === 1 ? '' : 's'}, most urgent first</span></div><div class="${grid}">${items.slice(0, SHOW).map(x => x.html).join('')}</div>${items.length > SHOW ? `<details class="mt-3"><summary class="text-sm font-bold text-primary cursor-pointer w-fit">Show ${items.length - SHOW} more</summary><div class="${grid} mt-3">${items.slice(SHOW).map(x => x.html).join('')}</div></details>` : ''}</div>`
    : '<div class="rounded-xl bg-emerald-50 border-l-4 border-l-emerald-600 p-4 text-sm font-semibold">Nothing is stuck. Every applicant is moving.</div>';
  const f = s.funnel, mx = Math.max(1, f[0].count), drops = f.map((x, i) => i ? f[i - 1].count - x.count : 0), worst = Math.max(...drops);
  const funnel = f.map((x, i) => { const w = drops[i] > 0 && drops[i] === worst; return `<div><div class="flex justify-between text-sm mb-1"><span class="font-semibold">${x.stage}</span><span><b>${x.count}</b>${drops[i] > 0 ? ` <span class="${w ? 'text-tertiary-container font-bold' : 'text-outline'} text-xs ml-1">−${drops[i]}${w ? ' biggest drop' : ''}</span>` : ''}</span></div><div class="h-3 rounded-full bg-surface-container-high overflow-hidden"><div class="h-3 rounded-full ${w ? 'bg-tertiary-container' : 'bg-primary'}" style="width:${x.count ? Math.max(3, x.count / mx * 100) : 0}%"></div></div></div>` }).join('');
  const d = s.daily, m = Math.max(3, ...d.map(x => x.guided + x.online)), W = 520, Hh = 150, bw = W / d.length;
  const chart = `<svg viewBox="0 0 ${W} ${Hh + 22}" class="w-full" role="img" aria-label="Applications per day, last 30 days, split by guided and online">${[0, .5, 1].map(t => `<line x1="0" x2="${W}" y1="${Hh - t * Hh * .9}" y2="${Hh - t * Hh * .9}" stroke="#dbeafb"/>`).join('')}${d.map((x, i) => { const hg = x.guided / m * Hh * .9, ho = x.online / m * Hh * .9; return `<g><title>${new Date(x.day).toLocaleDateString([], { day: 'numeric', month: 'short' })}: ${x.guided} guided, ${x.online} online</title><rect x="${i * bw + 2}" y="${Hh - hg}" width="${bw - 4}" height="${hg}" fill="#005bb2" rx="1.5"/><rect x="${i * bw + 2}" y="${Hh - hg - ho}" width="${bw - 4}" height="${ho}" fill="#8fb4e8" rx="1.5"/></g>` }).join('')}<text x="0" y="${Hh + 16}" font-size="11" fill="#717785">${new Date(d[0].day).toLocaleDateString([], { day: 'numeric', month: 'short' })}</text><text x="${W}" y="${Hh + 16}" font-size="11" fill="#717785" text-anchor="end">Today</text></svg>`;
  const prod = s.products.map(p => `<tr><td><b>${p.id}</b> <span class="text-outline text-xs">${esc(p.name)}</span></td><td>${p.captured}</td><td>${p.confirmed}</td><td>${p.unplaced}</td><td>${p.openSlots}${p.openSlots < p.unplaced ? ' <span class="pill bg-tertiary-fixed text-on-tertiary-fixed-variant">short</span>' : ''}</td><td>${p.realized}</td></tr>`).join('');
  const sd = s.supplyDemand.map(x => `<tr><td><b>${x.product}</b> · ${x.region}</td><td>${x.demand}</td><td>${x.supply}</td><td>${x.gap >= 3 ? pill('Need ' + x.gap + ' more', 'bg-tertiary-fixed text-on-tertiary-fixed-variant') : x.gap > 0 ? pill('Tight', 'bg-amber-100 text-amber-900') : pill('Covered', 'bg-emerald-100 text-emerald-900')}</td></tr>`).join('');
  const sm = s.startMonths, sx = Math.max(2, ...sm.flatMap(x => [x.demand, x.supply])), mw = 520 / sm.length;
  const mchart = `<svg viewBox="0 0 520 150" class="w-full" role="img" aria-label="Applicants who want to start each month versus opportunity slots starting that month">${sm.map((x, i) => { const a = x.demand / sx * 100, b = x.supply / sx * 100; return `<g><title>${x.month}: ${x.demand} applicants available, ${x.supply} slots start</title><rect x="${i * mw + 6}" y="${110 - a}" width="${mw / 2 - 7}" height="${a}" fill="#d34029" rx="2"/><rect x="${i * mw + mw / 2}" y="${110 - b}" width="${mw / 2 - 7}" height="${b}" fill="#005bb2" rx="2"/><text x="${i * mw + mw / 2}" y="130" font-size="11" fill="#717785" text-anchor="middle">${new Date(x.month + '-02').toLocaleDateString([], { month: 'short' })}</text></g>` }).join('')}</svg>`;
  $('#v-dash').innerHTML = `${head('What needs a decision today', s.total ? `${s.total} applicants captured. ${active} are being worked on and ${k.realized} are realized.` : 'No applicants yet. Share the /apply link to start.')}
  ${todo}
  <div class="grid gap-4 grid-cols-2 xl:grid-cols-4">${kpi('New this week', k.lastWeek, wk, 'bg-primary')}${kpi('Email confirmed', pct(k.verifyRate), k.hoursToVerify != null ? `Typical wait ${num(k.hoursToVerify)} h` : 'No confirmations yet', 'bg-tertiary-container')}${kpi('Open opportunities', k.openOpps, `${k.openSlots} open slots`, 'bg-secondary')}${kpi('Realized', k.realized, s.total ? pct(k.realized / s.total) + ' of captured' : '—', 'bg-emerald-600')}</div>
  <div class="grid xl:grid-cols-12 gap-6 items-start">
    <div class="card p-6 xl:col-span-7"><h2 class="font-display font-bold text-lg">Where applicants drop off</h2><p class="text-sm text-on-surface-variant mb-5">Each bar is everyone who reached that stage or went further. The red bar is your biggest loss.</p><div class="space-y-3">${funnel}</div></div>
    <div class="card p-6 xl:col-span-5"><h2 class="font-display font-bold text-lg">Applications, last 30 days</h2><p class="text-sm text-on-surface-variant mb-2">${d.reduce((a, x) => a + x.guided + x.online, 0)} applications</p>${legend([['#005bb2', 'Guided at university'], ['#8fb4e8', 'Online']])}${chart}</div>
  </div>
  <div class="grid xl:grid-cols-2 gap-6 items-start">
    <div class="card overflow-hidden"><div class="p-6 pb-3"><h2 class="font-display font-bold text-lg">Applicants per product</h2><p class="text-sm text-on-surface-variant">“Unplaced” are confirmed applicants still looking for an opportunity.</p></div><div class="overflow-x-auto"><table class="w-full"><thead><tr><th>Product</th><th>Captured</th><th>Confirmed</th><th>Unplaced</th><th>Open slots</th><th>Realized</th></tr></thead><tbody>${prod}</tbody></table></div></div>
    <div class="card overflow-hidden"><div class="p-6 pb-3"><h2 class="font-display font-bold text-lg">Supply and demand by destination</h2><p class="text-sm text-on-surface-variant">Unplaced applicants who want a region, against open slots there.${Object.values(s.anywhere).some(Boolean) ? ' Applicants open to “Anywhere” are not counted: ' + Object.entries(s.anywhere).filter(x => x[1]).map(x => x[0] + ' ' + x[1]).join(', ') + '.' : ''}</p></div><div class="overflow-x-auto">${sd ? `<table class="w-full"><thead><tr><th>Product and region</th><th>Want it</th><th>Open slots</th><th>Status</th></tr></thead><tbody>${sd}</tbody></table>` : '<p class="p-6 pt-0 text-sm text-outline">Appears when applicants and opportunities exist.</p>'}</div></div>
  </div>
  <div class="card p-6"><h2 class="font-display font-bold text-lg">When applicants can leave, against when slots start</h2><p class="text-sm text-on-surface-variant mb-2">Plan your opportunity sourcing around the months where red is higher than blue.</p>${legend([['#d34029', 'Applicants available'], ['#005bb2', 'Slots starting']])}${mchart}</div>`;
};
A.alert = a => { const f = a.dataset.f; PF = { status: '', product: '', lead: '', mode: '' }; if (f === 'nocv' || f === 'nomgr') PF.lead = f; else PF.status = f; go('pipeline') };

// ---------- attraction ----------
let AMODE = '';
A.amode = a => { AMODE = a.dataset.m; V.attraction() };
V.attraction = async () => {
  const s = AMODE ? await api('/api/stats?mode=' + AMODE) : S, c = s.channels, tot = s.total, mode = S.channels.mode;
  const seg = `<div class="flex rounded-lg bg-surface-container p-1 gap-1" role="group" aria-label="Show applicants captured">${[['', 'All'], ['guided', 'At university'], ['online', 'Online']].map(([k, n]) => `<button class="px-3 py-1.5 rounded-md text-sm font-semibold ${AMODE === k ? 'bg-white shadow-sm text-primary' : 'text-on-surface-variant'}" aria-pressed="${AMODE === k}" data-act="amode" data-m="${k}">${n}</button>`).join('')}</div>`;
  const modeCard = m => `<div class="card p-5"><div class="text-xs font-semibold text-secondary">${m.name}</div><div class="font-display font-extrabold text-4xl mt-2">${m.count}</div><div class="text-xs text-on-surface-variant mt-1">${pct(m.count ? m.confirmed / m.count : 0)} confirmed their email · ${m.realized} realized</div></div>`;
  const rows = s.ams.map(a => `<tr><td><b>${esc(a.name)}</b>${a.active ? '' : ' ' + pill('Inactive', 'bg-gray-200 text-gray-700')}</td><td>${a.count}</td><td>${a.count ? pct(a.confirmedRate) : '—'}</td><td>${a.understoodRate == null ? '—' : (a.understoodRate < .7 ? `<span class="text-tertiary-container font-bold">${pct(a.understoodRate)}</span>` : pct(a.understoodRate))}</td><td>${a.avgRating == null ? '—' : a.avgRating.toFixed(1) + ' ★'}</td><td>${a.realized}</td><td><button class="btn s sm" data-act="copylink" data-am="${esc(a.code)}">Copy link</button></td></tr>`).join('');
  $('#v-attraction').innerHTML = `${head('Attraction', AMODE === 'guided' ? 'Applicants who filled the form at a university with an AIESEC member.' : AMODE === 'online' ? 'Applicants who filled the form online, for example from an Instagram post.' : 'Where applicants come from, how well each attraction manager explains AIESEC, and which campuses and posts perform.', seg)}
  <div class="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">${modeCard(mode[0])}${modeCard(mode[1])}
   <div class="card p-5"><div class="text-xs font-semibold text-secondary">Want to join the team</div><div class="font-display font-extrabold text-4xl mt-2">${s.leads.join.yes}</div><div class="text-xs text-on-surface-variant mt-1">${s.leads.join.maybe} more said maybe · <button class="text-primary font-bold hover:underline" data-act="lead" data-l="join">Show</button></div></div>
   <div class="card p-5"><div class="text-xs font-semibold text-secondary">Want the Business and AI event</div><div class="font-display font-extrabold text-4xl mt-2">${s.leads.event.yes}</div><div class="text-xs text-on-surface-variant mt-1">${s.leads.event.maybe} more said maybe · <button class="text-primary font-bold hover:underline" data-act="lead" data-l="event">Show</button></div></div></div>
  <div class="card overflow-hidden"><div class="p-6 pb-3"><h2 class="font-display font-bold text-lg">Attraction managers</h2><p class="text-sm text-on-surface-variant">Based on the form answers “Did you clearly understand the explanation?” and the star rating. Red means under 70% understood.</p></div><div class="overflow-x-auto"><table class="w-full"><thead><tr><th>Manager</th><th>Captured</th><th>Confirmed</th><th>Understood</th><th>Rating</th><th>Realized</th><th>Personal link</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="text-outline">Add attraction managers in Teams.</td></tr>'}</tbody></table></div></div>
  <div class="grid lg:grid-cols-3 gap-6">
   <div class="card p-6"><h2 class="font-display font-bold text-lg mb-4">How they heard about us</h2><div class="space-y-3">${c.referral.map(r => bar(r.name, r.count, tot, 'bg-primary', `${pct(r.count ? r.confirmed / r.count : 0)} confirmed`)).join('') || empty('No data yet.')}</div></div>
   <div class="card p-6"><h2 class="font-display font-bold text-lg mb-1">Campaigns</h2><p class="text-xs text-on-surface-variant mb-4">Links with <code>?src=</code>, like an Instagram post</p><div class="space-y-3">${c.campaigns.map(r => bar(r.name, r.count, c.campaigns[0].count, 'bg-tertiary-container', `${pct(r.count ? r.confirmed / r.count : 0)} confirmed`)).join('') || empty('No tracked campaign yet. Build a link below.')}</div></div>
   <div class="card p-6"><h2 class="font-display font-bold text-lg mb-4">Universities</h2><div class="space-y-3">${s.universities.map(r => bar(r.name, r.count, s.universities[0].count, 'bg-secondary', `${pct(r.count ? r.confirmed / r.count : 0)} confirmed`)).join('') || empty('No data yet.')}</div></div>
  </div>
  <div class="card p-6"><h2 class="font-display font-bold text-lg">Tracked link builder</h2><p class="text-sm text-on-surface-variant mb-4">Give each member their own link for university tables, and a campaign name for each Instagram post. Everything they capture is credited to them in the dashboard.</p>
   <div class="grid md:grid-cols-[1fr_1fr_auto] gap-3 items-end"><label class="text-xs font-semibold">Attraction manager<select id="lb-am" class="in mt-1"><option value="">None (online)</option>${s.ams.filter(a => a.active).map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</select></label>
   <label class="text-xs font-semibold">Campaign name<input id="lb-src" class="in mt-1" placeholder="ig-post-12 or enit-table"></label><button class="btn p" data-act="buildlink">Copy link</button></div><div id="lb-out" class="mt-3 text-sm break-all text-primary font-semibold"></div></div>`;
};
const linkFor = (am, src) => { const u = new URL('/apply', location.origin); if (am) u.searchParams.set('am', am); if (src) u.searchParams.set('src', src.replace(/[^\w.-]/g, '-')); return u.toString() };
const copy = async t => { try { await navigator.clipboard.writeText(t); toast('Link copied') } catch { toast(t) } };
A.copylink = a => copy(linkFor(a.dataset.am, ''));
A.buildlink = () => { const l = linkFor($('#lb-am').value, $('#lb-src').value.trim()); $('#lb-out').textContent = l; copy(l) };
A.lead = a => { PF = { status: '', product: '', lead: a.dataset.l, mode: '' }; go('pipeline') };

// ---------- pipeline ----------
let PF = { status: '', product: '', lead: '', mode: '' };
const LEADS = { '': 'All applicants', join: 'Wants to join the team', event: 'Wants the event', nocv: 'No CV yet', noaccount: 'No AIESEC.org account', nomgr: 'No manager yet' };
function filtered() {
  const q = $('#search').value.trim().toLowerCase();
  return EPS.filter(e => (!PF.status || e.status === PF.status) && (!PF.product || e.product === PF.product) && (!PF.mode || e.capture_mode === PF.mode) &&
    (!PF.lead || (PF.lead === 'join' && e.join_interest === 'Yes') || (PF.lead === 'event' && e.event_interest === 'Yes') || (PF.lead === 'nocv' && !e.cv_len && !['pending_email', 'expired', 'rejected'].includes(e.status)) || (PF.lead === 'noaccount' && !e.aiesec_account && e.verified_at) || (PF.lead === 'nomgr' && !e.member_id && ['assigned', 'contacted', 'applied', 'interview'].includes(e.status))) &&
    (!q || [e.first_name, e.last_name, e.email, e.ref, e.university, e.field, e.am_name, e.campaign].join(' ').toLowerCase().includes(q)));
}
const sel = (id, opts, val) => `<select id="${id}" class="btn s" style="padding:0 8px">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
V.pipeline = () => {
  const r = filtered();
  $('#v-pipeline').innerHTML = `${head('Pipeline', `Showing ${r.length} of ${EPS.length}`, `<div class="flex gap-2 flex-wrap">${sel('f-status', [['', 'All statuses'], ...Object.entries(LABEL).map(([k, v]) => [k, `${v} (${S.status[k] || 0})`])], PF.status)}${sel('f-product', [['', 'All products'], ...Object.entries(PRODUCT).map(([k, v]) => [k, k + ' · ' + v])], PF.product)}${sel('f-mode', [['', 'Any source'], ['guided', 'Guided'], ['online', 'Online']], PF.mode)}${sel('f-lead', Object.entries(LEADS), PF.lead)}<button class="btn s" data-act="importapplicants"><span class="ms">upload_file</span>Import</button><button class="btn s" data-act="export"><span class="ms">file_download</span>Export</button><button class="btn p" data-act="addapplicant"><span class="ms">person_add</span>Add applicant</button></div>`)}
  <div class="card overflow-hidden"><div class="overflow-x-auto"><table class="w-full"><thead><tr><th style="width:36px"><input type="checkbox" id="pk-all" class="w-4 h-4 accent-[#005bb2]" aria-label="Select all shown"></th><th>Applicant</th><th>Wants</th><th>Source</th><th>Status</th><th>Manager</th><th>CV</th><th>Waiting</th></tr></thead><tbody>${r.slice(0, 300).map(e => { const late = e.status === 'assigned' && Date.now() - e.assigned_at > 864e5;
    return `<tr class="click" data-act="open" data-id="${e.id}" tabindex="0"><td data-act="noop" data-pass><input type="checkbox" class="pk w-4 h-4 accent-[#005bb2]" value="${e.id}" ${SEL.has(e.id) ? 'checked' : ''} aria-label="Select ${esc(e.first_name)} ${esc(e.last_name)}"></td><td><div class="font-semibold">${esc(e.first_name)} ${esc(e.last_name)}</div><div class="text-xs text-on-surface-variant">${esc(e.university)} · ${esc(e.email)}${e.email_check === 'domain_unverified' ? ' ' + pill('unchecked', 'bg-amber-100 text-amber-900') : ''}</div></td>
    <td><div class="font-semibold text-xs">${PRODUCT[e.product]}</div><div class="text-xs text-secondary">${esc((e.regions || '').split(',').join(', '))} · ${esc(e.duration)}</div></td>
    <td class="text-xs">${e.capture_mode === 'guided' ? `<b>Guided</b> · ${esc(e.am_name || '')}` : 'Online'}${e.campaign ? `<div class="text-outline">${esc(e.campaign)}</div>` : ''}</td>
    <td>${stPill(e.status)}</td><td class="text-xs">${e.owner_name ? esc(e.owner_name) + ' <span class="text-outline">' + e.dept_id + '</span>' : '<span class="text-outline">Not assigned</span>'}</td>
    <td class="text-xs">${e.cv_len ? '<span class="material-symbols-outlined ms text-emerald-600" title="CV on file">check_circle</span>' : '<span class="text-outline">None</span>'}</td>
    <td class="text-xs ${late ? 'text-tertiary-container font-bold' : 'text-on-surface-variant'}">${ago(e.status === 'pending_email' ? e.created_at : e.status === 'assigned' ? e.assigned_at : e.updated_at)}</td></tr>` }).join('')}</tbody></table></div>
  ${r.length ? '' : '<div class="p-10 text-center text-on-surface-variant text-sm">No applicants match. Clear the search or choose “All statuses”.</div>'}${r.length > 300 ? `<div class="p-3 text-xs text-outline text-center">Showing the first 300. Narrow the filters or export the CSV for all ${r.length}.</div>` : ''}</div>`;
  const shown = r.slice(0, 300).map(e => e.id); if ($('#pk-all')) $('#pk-all').checked = shown.length > 0 && shown.every(i => SEL.has(i));
  $('#pk-all').onchange = e => { shown.forEach(i => e.target.checked ? SEL.add(i) : SEL.delete(i)); V.pipeline() };
  $$('.pk').forEach(c => c.onchange = () => { c.checked ? SEL.add(+c.value) : SEL.delete(+c.value); V.pipeline() });
  if (SEL.size) { const mgr = TEAM.members.filter(m => m.role === 'product' && m.active);
    $('#v-pipeline').insertAdjacentHTML('beforeend', `<div class="fixed left-0 right-0 bottom-0 z-[55] lg:left-72 bg-white shadow-[0_-4px_20px_rgba(0,0,0,.12)] px-3 sm:px-6 pt-3" style="padding-bottom:calc(12px + env(safe-area-inset-bottom))" role="region" aria-label="Assign selected applicants">
     <div class="max-w-[1500px] mx-auto flex flex-wrap items-center gap-2"><b class="text-sm mr-1">${SEL.size} selected</b>
     <select id="bulk-mgr" class="in" style="width:auto;min-width:200px;flex:1 1 200px;max-width:340px" aria-label="Manager"><option value="">Choose a manager…</option>${['oGV', 'oGTe', 'oGTa', ...new Set(mgr.map(m => m.dept_id))].filter((d, i, a) => a.indexOf(d) === i).map(d => `<optgroup label="${esc(d)}">${mgr.filter(m => m.dept_id === d).map(m => `<option value="${m.id}">${esc(m.name)} · ${m.load}/${m.capacity}</option>`).join('')}</optgroup>`).join('')}</select>
     <button class="btn p" data-act="bulkassign">Assign</button><button class="btn s" data-act="bulkauto" title="Each applicant goes to the least busy manager of their product">Balance automatically</button><button class="btn s" data-act="bulkrelease">Remove manager</button><button class="btn s" data-act="bulkclear">Clear</button></div></div>`); }
  const bind = (id, k) => $(id).onchange = e => { PF[k] = e.target.value; V.pipeline() }; bind('#f-status', 'status'); bind('#f-product', 'product'); bind('#f-mode', 'mode'); bind('#f-lead', 'lead');
};
$('#search').oninput = () => { if (cur !== 'pipeline') go('pipeline'); else V.pipeline(); $('#search').focus() };
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('tr[data-act=open]')) A.open(e.target) });
A.open = a => openEp(+a.dataset.id);
A.noop = () => {};
const bulk = async (member_id, msg) => { const r = await post('/api/eps/assign', { ids: [...SEL], member_id }); SEL.clear(); const who = Object.entries(r.by).map(([n, c]) => `${n} (${c})`).join(', '); toast(`${r.assigned} updated${who ? ': ' + who : ''}${r.skipped ? `. ${r.skipped} skipped (not confirmed yet, already theirs, or no manager free).` : '.'}`); await load(true) };
A.bulkassign = async () => { const v = $('#bulk-mgr').value; if (!v) return toast('Choose a manager first.'); await bulk(+v) };
A.bulkauto = () => bulk('auto'); A.bulkrelease = () => bulk(null); A.bulkclear = () => { SEL.clear(); V.pipeline() };
A.export = () => { const r = filtered(), cols = ['ref', 'first_name', 'last_name', 'email', 'phone', 'university', 'field', 'year_of_study', 'interest', 'product', 'regions', 'start_date', 'duration', 'status', 'dept_id', 'owner_name', 'capture_mode', 'am_name', 'campaign', 'referral', 'join_interest', 'event_interest'];
  const csv = [cols.join(','), ...r.map(e => cols.map(c => '"' + String(e[c] ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"').join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'aiesec-bardo-applicants.csv'; a.click() };

// ---------- CV reading (shared) ----------
const lib = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('The file reader could not load. Paste the text instead.')); document.head.appendChild(s) });
async function readCv(file) {
  const n = file.name.toLowerCase(); if (file.size > 6e6) throw new Error('This file is larger than 6 MB.');
  if (n.endsWith('.txt')) return file.text();
  if (n.endsWith('.pdf')) { if (!window.pdfjsLib) { await lib('https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js' }
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; let out = ''; for (let i = 1; i <= Math.min(pdf.numPages, 6); i++) { const t = await (await pdf.getPage(i)).getTextContent(); out += t.items.map(x => x.str).join(' ') + '\n' } return out }
  if (n.endsWith('.docx')) { if (!window.mammoth) await lib('https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.browser.min.js'); return (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value }
  throw new Error('Use a PDF, Word (.docx) or text file.');
}
async function fileToTextarea(input, target, status) {
  const f = input.files[0]; if (!f) return; status.textContent = 'Reading the CV…';
  try { const t = (await readCv(f)).replace(/\s+\n/g, '\n').trim(); if (t.length < 40) throw new Error('No text found. If it is a scanned image, paste the text instead.'); target.value = t.slice(0, 20000); status.textContent = `Read about ${t.split(/\s+/).length} words. Check the text before saving.` } catch (e) { status.textContent = e.message }
}

// ---------- applicant drawer ----------
async function openEp(id) {
  const { ep, events, apps } = await api('/api/eps/' + id), pool = TEAM.members.filter(m => m.role === 'product' && m.active);
  const skills = Object.entries(ep.skills || {}).sort((a, b) => b[1] - a[1]);
  const kv = (a, b) => `<div><dt class="text-xs text-outline">${a}</dt><dd class="font-semibold break-words text-sm">${esc(b || '—')}</dd></div>`;
  $('#drawer-body').innerHTML = `<div class="flex justify-between items-start gap-3"><div><div class="text-xs text-outline">${esc(ep.ref)} · ${ep.capture_mode === 'guided' ? 'Guided by ' + esc(ep.member_name || '') : 'Online'}</div><h2 class="font-display font-bold text-2xl tracking-tight">${esc(ep.first_name)} ${esc(ep.last_name)}</h2><div class="mt-2 flex gap-2 flex-wrap">${stPill(ep.status)}${pill(PRODUCT[ep.product], 'bg-primary-fixed text-on-primary-fixed')}${ep.aiesec_account ? pill('AIESEC.org account', 'bg-emerald-100 text-emerald-900') : ''}</div></div><button data-act="close" class="p-2 rounded-lg hover:bg-surface-container" aria-label="Close"><span class="ms">close</span></button></div>
  <dl class="mt-6 grid grid-cols-2 gap-x-4 gap-y-3">${kv('Email', ep.email)}${kv('Phone', ep.phone)}${kv('University', ep.university)}${kv('Field and year', ep.field + ' · ' + ep.year_of_study)}${kv('Wants', ep.interest)}${kv('Destinations', (ep.regions || '').split(',').join(', '))}${kv('Available from', fmtD(ep.start_date))}${kv('Duration', ep.duration)}${kv('Motivation', ep.motivation)}${kv('Heard about us', ep.referral + (ep.campaign ? ' (' + ep.campaign + ')' : ''))}${kv('Join the team', ep.join_interest)}${kv('Business and AI event', ep.event_interest)}${ep.understood ? kv('Explanation understood', ep.understood) : ''}${ep.rating ? kv('Rating of manager', '★'.repeat(ep.rating)) : ''}</dl>
  <div class="mt-6 grid gap-3">
   <label class="text-xs font-semibold">Stage<select id="d-status" class="in mt-1">${Object.entries(LABEL).map(([k, v]) => `<option value="${k}" ${k === ep.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
   ${pool.length ? `<label class="text-xs font-semibold">Manager<select id="d-owner" class="in mt-1">${[ep.dept_id, ...new Set(pool.map(m => m.dept_id))].filter((d, i, a) => d && a.indexOf(d) === i).map(d => `<optgroup label="${esc(d)}${d === ep.dept_id ? ' (their department)' : ''}">${pool.filter(m => m.dept_id === d).map(m => `<option value="${m.id}" ${m.id === ep.member_id ? 'selected' : ''}>${esc(m.name)} · ${m.load}/${m.capacity}</option>`).join('')}</optgroup>`).join('')}</select></label>` : ''}
   <label class="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" id="d-acc" class="w-4 h-4 accent-[#005bb2]" ${ep.aiesec_account ? 'checked' : ''}> AIESEC.org account created</label>
   ${ep.status === 'pending_email' ? '<button class="btn s" data-act="resend" data-id="' + ep.id + '">Resend confirmation email</button>' : ''}</div>
  <h3 class="font-display font-bold mt-8 mb-2">CV and skills</h3>
  ${skills.length ? `<div>${skills.slice(0, 14).map(([k]) => `<span class="chip g">${esc(k)}</span>`).join('')}</div>` : '<p class="text-sm text-outline">No skills detected yet.</p>'}
  ${ep.cv_text ? `<details class="mt-2"><summary class="text-sm font-semibold text-primary cursor-pointer">Read the CV text</summary><pre class="mt-2 text-xs whitespace-pre-wrap font-sans bg-surface-container-low rounded-lg p-3 max-h-64 overflow-auto">${esc(ep.cv_text)}</pre></details>` : ''}
  <details class="mt-3"><summary class="text-sm font-semibold text-primary cursor-pointer">${ep.cv_text ? 'Replace the CV' : 'Add a CV'}</summary><div class="mt-2 space-y-2"><input type="file" id="d-cvfile" accept=".pdf,.docx,.txt" class="text-xs"><div id="d-cvst" class="text-xs text-on-surface-variant"></div><textarea id="d-cv" class="in" rows="5" placeholder="Paste the CV text"></textarea><button class="btn s sm" data-act="savecv" data-id="${ep.id}">Save CV</button></div></details>
  <h3 class="font-display font-bold mt-8 mb-2">Opportunities that fit</h3><div id="d-sugg" class="space-y-2 text-sm text-outline">Looking…</div>
  ${apps.length ? `<h3 class="font-display font-bold mt-8 mb-2">Proposed and applied</h3><div class="space-y-2">${apps.map(a => `<div class="flex items-center gap-2 text-sm"><div class="flex-1 min-w-0"><div class="font-semibold truncate">${esc(a.title)}</div><div class="text-xs text-outline">${esc(a.country)}${a.score ? ' · ' + a.score + '% match' : ''}</div></div><select class="in" style="width:140px;height:32px;font-size:12px" data-act-change="appstatus" data-id="${a.id}">${['proposed', 'applied', 'interview', 'accepted', 'approved', 'realized', 'rejected', 'withdrawn'].map(s => `<option ${s === a.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`).join('')}</div>` : ''}
  <h3 class="font-display font-bold mt-8 mb-3">History</h3><ol class="space-y-3 border-l-2 border-surface-container-high pl-4">${events.map(v => `<li class="text-sm"><div class="font-semibold">${esc(v.kind.replace('_', ' '))}</div><div class="text-xs text-on-surface-variant">${esc(v.detail || '')} · ${new Date(v.ts).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div></li>`).join('')}</ol>`;
  $('#drawer').classList.add('on'); $('#scrim').classList.remove('hidden'); $('#drawer').dataset.id = id;
  const done = async () => { await load(true); openEp(id) };
  $('#d-status').onchange = async e => { await post(`/api/eps/${id}/status`, { status: e.target.value }); done() };
  if ($('#d-owner')) $('#d-owner').onchange = async e => { await post(`/api/eps/${id}/reassign`, { member_id: +e.target.value }); toast('Manager changed. They were emailed.'); done() };
  $('#d-acc').onchange = async e => { await post(`/api/eps/${id}/account`, { value: e.target.checked }); done() };
  $('#d-cvfile').onchange = e => fileToTextarea(e.target, $('#d-cv'), $('#d-cvst'));
  $$('[data-act-change=appstatus]').forEach(s => s.onchange = async e => { await post(`/api/applications/${s.dataset.id}/status`, { status: e.target.value }); done() });
  api(`/api/eps/${id}/match`).then(r => { $('#d-sugg').innerHTML = r.results.length ? r.results.slice(0, 5).map(x => `<div class="flex items-center gap-3 p-2 rounded-lg bg-surface-container-low"><div class="font-display font-extrabold text-lg w-12 text-center ${x.score >= 70 ? 'text-emerald-700' : x.score >= 50 ? 'text-amber-700' : 'text-outline'}">${x.score}%</div><div class="flex-1 min-w-0"><div class="font-semibold text-on-surface truncate">${esc(x.title)}</div><div class="text-xs">${esc(x.country)} · ${num(x.duration_months)} months · ${esc(x.product)}</div></div>${x.proposed ? pill('Proposed', 'bg-emerald-100 text-emerald-900') : `<button class="btn s sm" data-act="propose" data-ep="${id}" data-opp="${x.opp_id}" data-score="${x.score}">Propose</button>`}</div>`).join('') : 'No open opportunity fits yet. Add opportunities in the Opportunities tab.' }).catch(() => { $('#d-sugg').textContent = 'Could not load suggestions.' });
}
function closeEp() { $('#drawer').classList.remove('on'); $('#scrim').classList.add('hidden') }
A.close = closeEp;
A.resend = async a => { await post(`/api/eps/${a.dataset.id}/resend`); toast('Confirmation email resent'); openEp(+a.dataset.id) };
A.savecv = async a => { await post(`/api/eps/${a.dataset.id}/cv`, { text: $('#d-cv').value }); toast('CV saved'); await load(true); openEp(+a.dataset.id) };
A.propose = async a => { const r = await post('/api/applications', { ep_id: +a.dataset.ep, opp_id: +a.dataset.opp, score: +a.dataset.score }); toast(r.already ? 'Already proposed' : 'Proposed. The applicant was emailed.'); a.outerHTML = pill('Proposed', 'bg-emerald-100 text-emerald-900'); load(true) };
