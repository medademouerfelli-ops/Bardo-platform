'use strict';
// Bardo dashboard, part 2: opportunities, matching, teams, automations, outbox
let META = { COUNTRIES: [] };
const fld = (label, inner, cls = '') => `<label class="text-xs font-semibold block ${cls}">${label}${inner}</label>`;
const tierCls = t => t === 'strong' ? 'bg-emerald-100 text-emerald-900' : t === 'possible' ? 'bg-amber-100 text-amber-900' : 'bg-gray-200 text-gray-700';
const tierTxt = t => t === 'strong' ? 'Strong match' : t === 'possible' ? 'Possible' : 'Weak';

// ---------- opportunities ----------
V.opps = () => {
  const rows = OPPS.map(o => { const closed = o.status !== 'open' || (o.deadline && Date.parse(o.deadline) + 864e5 < Date.now());
    return `<tr><td><div class="font-semibold">${esc(o.title)}</div><div class="text-xs text-on-surface-variant">${esc(o.city ? o.city + ', ' : '')}${esc(o.country)} · ${esc(o.region || '')}</div>${o.link ? `<a class="text-xs text-primary font-semibold hover:underline" href="${esc(o.link)}" target="_blank" rel="noopener">Open listing</a>` : ''}</td>
    <td>${pill(o.product, 'bg-primary-fixed text-on-primary-fixed')}</td><td class="text-xs">${fmtD(o.start_date)}<div class="text-outline">${num(o.duration_months)} months</div></td><td class="text-xs">${o.deadline ? fmtD(o.deadline) : '—'}</td>
    <td class="text-xs"><b>${o.slots_left}</b> of ${o.slots} left<div class="text-outline">${o.proposed} proposed</div></td><td>${closed ? pill(o.status === 'open' ? 'Deadline passed' : 'Closed', 'bg-gray-200 text-gray-700') : pill('Open', 'bg-emerald-100 text-emerald-900')}</td>
    <td class="whitespace-nowrap"><button class="btn s sm" data-act="findcands" data-id="${o.id}">Find candidates</button> <button class="btn s sm" data-act="toggleopp" data-id="${o.id}" data-s="${o.status === 'open' ? 'closed' : 'open'}">${o.status === 'open' ? 'Close' : 'Reopen'}</button> <button class="btn sm" style="color:#ba1a1a" data-act="delopp" data-id="${o.id}" aria-label="Delete ${esc(o.title)}"><span class="ms" style="font-size:18px">delete</span></button></td></tr>` }).join('');
  $('#v-opps').innerHTML = `${head('Opportunities', 'Add what you can offer. Bardo ranks unplaced applicants for each one and alerts the right department.', `<div class="flex gap-2"><button class="btn s" data-act="importopps"><span class="ms">upload_file</span>Import CSV</button><button class="btn p" data-act="addopp"><span class="ms">add</span>Add opportunity</button></div>`)}
  <div class="card overflow-hidden"><div class="overflow-x-auto"><table class="w-full"><thead><tr><th>Opportunity</th><th>Product</th><th>Starts</th><th>Apply before</th><th>Slots</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${OPPS.length ? '' : '<div class="p-10 text-center text-sm text-on-surface-variant">No opportunities yet. Add one, or import a CSV exported from your opportunity list.</div>'}</div>`;
};
const dlg = html => { $('#dlg-body').innerHTML = html; if (!$('#dlg').open) $('#dlg').showModal() };
A.dlgclose = () => $('#dlg').close();
A.addopp = () => dlg(`<form id="oppform" class="space-y-3"><h2 class="font-display font-bold text-xl">Add opportunity</h2>
 <div class="grid grid-cols-2 gap-3">${fld('Title', '<input class="in mt-1" name="title" required placeholder="Web developer intern">', 'col-span-2')}
 ${fld('Product', '<select class="in mt-1" name="product"><option value="GTe">GTe · Professional</option><option value="GTa">GTa · Teacher</option><option value="GV">GV · Volunteer</option></select>')}${fld('Slots', '<input class="in mt-1" name="slots" type="number" min="1" value="1">')}
 ${fld('Country', '<input class="in mt-1" name="country" list="oc" required>')}${fld('City', '<input class="in mt-1" name="city">')}
 ${fld('Duration in months', '<input class="in mt-1" name="duration_months" type="number" step="0.5" min="0.5" value="6">')}${fld('Starts', '<input class="in mt-1" name="start_date" type="date" required>')}
 ${fld('Apply before', '<input class="in mt-1" name="deadline" type="date">')}${fld('Listing link', '<input class="in mt-1" name="link" type="url" placeholder="https://">')}
 ${fld('Required skills, separated by commas', '<input class="in mt-1" name="skills" placeholder="Python, SQL, English">', 'col-span-2')}${fld('Description', '<textarea class="in mt-1" name="description" rows="4" placeholder="What the intern will do"></textarea>', 'col-span-2')}</div>
 <datalist id="oc">${META.COUNTRIES.map(c => `<option value="${esc(c)}">`).join('')}</datalist><div id="oppErr" class="text-error text-sm" role="alert"></div>
 <div class="flex justify-end gap-2"><button type="button" class="btn s" data-act="dlgclose">Cancel</button><button class="btn p">Add and find candidates</button></div></form>`);
document.addEventListener('submit', async e => {
  if (e.target.id === 'oppform') { e.preventDefault(); try { const b = Object.fromEntries(new FormData(e.target)); const r = await post('/api/opps', b); $('#dlg').close(); toast('Added. The department was alerted if candidates were found.'); await load(true); M.tab = 'opp'; M.oppId = String(r.id); M.res = null; go('matching'); runOppMatch() } catch (err) { $('#oppErr').textContent = err.errors ? Object.values(err.errors)[0] : err.message } }
  if (e.target.id === 'impteam') { e.preventDefault(); try { const rows = parseCsv($('#impteamtext').value); if (!rows.length) throw new Error('Paste the CSV with its header row first.'); const r = await post('/api/team/import', { rows, pause_existing: $('#impteam-pause').checked }); $('#impteam-out').innerHTML = `<b>${r.added}</b> added${r.paused ? `, ${r.paused} earlier members paused` : ''}.${r.errors.length ? '<br>' + r.errors.slice(0, 8).map(esc).join('<br>') : ''}`; await load(true) } catch (err) { $('#impteam-out').textContent = err.message } }
  if (e.target.id === 'impform') { e.preventDefault(); try { const rows = parseCsv($('#imptext').value); if (!rows.length) throw new Error('Paste the CSV with its header row first.'); const r = await post('/api/opps/import', { rows }); $('#imp-out').innerHTML = `<b>${r.added}</b> added.${r.errors.length ? '<br>' + r.errors.slice(0, 8).map(esc).join('<br>') : ''}`; await load(true) } catch (err) { $('#imp-out').textContent = err.message } }
});
A.importteam = () => dlg(`<form id="impteam" class="space-y-3"><h2 class="font-display font-bold text-xl">Import team</h2><p class="text-sm text-on-surface-variant">Paste CSV with this header row. Role is <b>product</b> (needs a department: oGV, oGTa or oGTe) or <b>am</b> (attraction manager, gets a personal form link).</p>
 <code class="block text-xs bg-surface-container-low p-2 rounded break-all">name,email,role,dept_id,capacity</code>
 <textarea id="impteamtext" class="in" rows="8" placeholder="Paste rows here"></textarea>
 <label class="flex items-start gap-2 text-sm"><input type="checkbox" id="impteam-pause" class="mt-1"><span>Pause all current members first. Use this to replace the example team. You can resume anyone later.</span></label>
 <div id="impteam-out" class="text-sm" role="status"></div>
 <div class="flex justify-between gap-2"><a class="btn s" download="team-template.csv" href="data:text/csv;charset=utf-8,name%2Cemail%2Crole%2Cdept_id%2Ccapacity%0AAmira%20Ben%20Salah%2Camira%40example.org%2Cproduct%2CoGV%2C8%0AYassine%20Trabelsi%2Cyassine%40example.org%2Cproduct%2CoGTa%2C8%0ASelma%20Jebali%2Cselma%40example.org%2Cproduct%2CoGTe%2C8%0AMehdi%20Gharbi%2Cmehdi%40example.org%2Cam%2C%2C0">Download template</a><span class="flex gap-2"><button type="button" class="btn s" data-act="dlgclose">Close</button><button class="btn p">Import</button></span></div></form>`);
A.importopps = () => dlg(`<form id="impform" class="space-y-3"><h2 class="font-display font-bold text-xl">Import opportunities</h2><p class="text-sm text-on-surface-variant">Paste CSV with this header row. Dates are YYYY-MM-DD, skills are separated by semicolons.</p>
 <code class="block text-xs bg-surface-container-low p-2 rounded break-all">title,product,country,city,duration_months,start_date,deadline,skills,description,slots,link</code>
 <textarea id="imptext" class="in" rows="8" placeholder="Paste rows here"></textarea><div id="imp-out" class="text-sm" role="status"></div>
 <div class="flex justify-between gap-2"><a class="btn s" download="opportunities-template.csv" href="data:text/csv;charset=utf-8,title%2Cproduct%2Ccountry%2Ccity%2Cduration_months%2Cstart_date%2Cdeadline%2Cskills%2Cdescription%2Cslots%2Clink%0AWeb%20developer%20intern%2CGTe%2CPortugal%2CLisbon%2C6%2C2027-02-01%2C2027-01-10%2CPython%3BSQL%3BEnglish%2CBuild%20web%20apps%2C2%2Chttps%3A%2F%2Faiesec.org">Download template</a><span class="flex gap-2"><button type="button" class="btn s" data-act="dlgclose">Close</button><button class="btn p">Import</button></span></div></form>`);
function parseCsv(t) { // handles quoted fields with commas
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++ } else if (c === '"') q = false; else f += c }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = '' } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim())) rows.push(row); row = [] } else f += c }
  row.push(f); if (row.some(x => x.trim())) rows.push(row);
  if (rows.length < 2) return []; const h = rows[0].map(x => x.trim().toLowerCase());
  return rows.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()]))).map(o => ({ ...o, skills: (o.skills || '').replace(/;/g, ',') }));
}
A.findcands = a => { M.tab = 'opp'; M.oppId = a.dataset.id; M.res = null; go('matching'); runOppMatch() };
A.toggleopp = async a => { await post('/api/opps/' + a.dataset.id, { status: a.dataset.s }); await load(true) };
A.delopp = async a => { if (confirm('Delete this opportunity and its proposals?')) { await api('/api/opps/' + a.dataset.id, { method: 'DELETE' }); await load(true) } };

// ---------- matching ----------
let M = { tab: 'opp', oppId: '', scope: 'active', any: false, res: null, cv: { text: '', field: '', product: '', regions: [], duration: '', start_date: '', epId: '' }, cvRes: null, busy: false };
const REG = ['Europe', 'Asia', 'South America', 'Egypt', 'Other', 'Anywhere'], DUR = ['1–3 months', '3–6 months', '6–12 months', 'Flexible'];
V.matching = () => {
  const open = OPPS.filter(o => o.status === 'open'), c = M.cv;
  $('#v-matching').innerHTML = `${head('Matching', 'Give an opportunity to get the CVs that fit it, or give a CV to get the opportunities that fit.')}
  <div class="flex gap-2" role="tablist"><button role="tab" aria-selected="${M.tab === 'opp'}" class="btn ${M.tab === 'opp' ? 'p' : 's'}" data-act="mtab" data-t="opp">I have an opportunity</button><button role="tab" aria-selected="${M.tab === 'cv'}" class="btn ${M.tab === 'cv' ? 'p' : 's'}" data-act="mtab" data-t="cv">I have a CV</button></div>
  ${M.tab === 'opp' ? `<div class="card p-5"><h2 class="font-display font-bold">Have an aiesec.org link?</h2><p class="text-sm text-on-surface-variant mt-1">Paste the opportunity link. Bardo reads the requirements, saves it with your opportunities and ranks the CVs that fit.</p>
    <div class="flex gap-2 flex-wrap mt-3"><input id="m-url" class="in" style="flex:1 1 260px" inputmode="url" placeholder="https://aiesec.org/opportunity/global-teacher/1332209" value="${esc(M.url || '')}" aria-label="aiesec.org opportunity link"><button class="btn p" data-act="readlink" id="m-urlbtn">Read and find CVs</button></div><div id="m-urlmsg" class="mt-3" aria-live="polite"></div></div>
   <div class="card p-5 grid md:grid-cols-[1fr_auto] gap-4 items-end">
    ${fld('Opportunity', `<select id="m-opp" class="in mt-1"><option value="">Choose an opportunity</option>${open.map(o => `<option value="${o.id}" ${String(o.id) === M.oppId ? 'selected' : ''}>${esc(o.title)} · ${esc(o.country)} · ${o.product}</option>`).join('')}</select>`)}
    <button class="btn p" data-act="runopp" ${open.length ? '' : 'disabled'}>Find candidates</button>
    <div class="md:col-span-2 flex gap-5 flex-wrap text-sm"><label class="flex items-center gap-2"><input type="checkbox" id="m-scope" class="w-4 h-4 accent-[#005bb2]" ${M.scope === 'all' ? 'checked' : ''}> Include applicants who have not confirmed their email</label><label class="flex items-center gap-2"><input type="checkbox" id="m-any" class="w-4 h-4 accent-[#005bb2]" ${M.any ? 'checked' : ''}> Include applicants who chose another product</label></div></div>`
  : `<div class="card p-5 grid md:grid-cols-2 gap-4">
    ${fld('Start from an applicant (optional)', `<select id="m-ep" class="in mt-1"><option value="">Paste any CV instead</option>${EPS.filter(e => !['expired', 'rejected'].includes(e.status)).map(e => `<option value="${e.id}" ${String(e.id) === String(c.epId) ? 'selected' : ''}>${esc(e.first_name + ' ' + e.last_name)} · ${e.product}${e.cv_len ? '' : ' · no CV'}</option>`).join('')}</select>`)}
    ${fld('Or upload a CV file (PDF, Word, text)', '<input type="file" id="m-file" accept=".pdf,.docx,.txt" class="block mt-2 text-xs"><div id="m-fst" class="text-xs text-on-surface-variant mt-1"></div>')}
    ${fld('CV text', `<textarea id="m-cv" class="in mt-1" rows="8" placeholder="Paste the CV here">${esc(c.text)}</textarea>`, 'md:col-span-2')}
    ${fld('Field of study', `<input id="m-field" class="in mt-1" value="${esc(c.field)}">`)}
    ${fld('Product', `<select id="m-prod" class="in mt-1"><option value="">Any product</option>${Object.entries(PRODUCT).map(([k, v]) => `<option value="${k}" ${c.product === k ? 'selected' : ''}>${k} · ${v}</option>`).join('')}</select>`)}
    ${fld('Destinations', `<div class="flex gap-3 flex-wrap mt-2 font-normal text-sm">${REG.map(r => `<label class="flex items-center gap-1.5"><input type="checkbox" class="m-reg w-4 h-4 accent-[#005bb2]" value="${r}" ${c.regions.includes(r) ? 'checked' : ''}>${r}</label>`).join('')}</div>`)}
    ${fld('Duration', `<select id="m-dur" class="in mt-1"><option value="">Not specified</option>${DUR.map(d => `<option ${c.duration === d ? 'selected' : ''}>${d}</option>`).join('')}</select>`)}
    ${fld('Available from', `<input id="m-start" type="date" class="in mt-1" value="${esc(c.start_date)}">`)}
    <div class="flex items-end justify-between gap-3"><label class="flex items-center gap-2 text-sm"><input type="checkbox" id="m-any2" class="w-4 h-4 accent-[#005bb2]" ${M.any ? 'checked' : ''}> Include other products</label><button class="btn p" data-act="runcv">Find opportunities</button></div></div>`}
  <div id="m-res" aria-live="polite"></div>`;
  if ($('#m-opp')) { $('#m-opp').onchange = e => { M.oppId = e.target.value; M.res = null; if (M.oppId) runOppMatch(); else showRes() }; $('#m-scope').onchange = e => { M.scope = e.target.checked ? 'all' : 'active'; if (M.oppId) runOppMatch() }; $('#m-any').onchange = e => { M.any = e.target.checked; if (M.oppId) runOppMatch() } }
  if ($('#m-cv')) {
    $('#m-cv').oninput = e => c.text = e.target.value; $('#m-field').oninput = e => c.field = e.target.value; $('#m-prod').onchange = e => c.product = e.target.value; $('#m-dur').onchange = e => c.duration = e.target.value; $('#m-start').onchange = e => c.start_date = e.target.value; $('#m-any2').onchange = e => M.any = e.target.checked;
    $$('.m-reg').forEach(x => x.onchange = () => c.regions = $$('.m-reg:checked').map(i => i.value));
    $('#m-file').onchange = async e => { await fileToTextarea(e.target, $('#m-cv'), $('#m-fst')); c.text = $('#m-cv').value };
    $('#m-ep').onchange = async e => { c.epId = e.target.value; if (!c.epId) return; try { const { ep } = await api('/api/eps/' + c.epId); Object.assign(c, { text: ep.cv_text || '', field: ep.field || '', product: ep.product, regions: (ep.regions || '').split(',').filter(Boolean), duration: ep.duration || '', start_date: ep.start_date || '' }); M.cvRes = null; V.matching(); if (!ep.cv_text) toast('This applicant has no CV. Results use their form answers only.') } catch (er) { fail(er) } }
  }
  showRes();
};
const urlMsg = (h, cls = '') => { const el = $('#m-urlmsg'); if (el) el.innerHTML = h ? `<div class="text-sm rounded-lg p-3 ${cls || 'bg-surface-container-low'}">${h}</div>` : ''; };
const oppDialog = (r, url) => { const f = r.fields, miss = new Set(r.missing); const mark = k => miss.has(k) ? ' style="border-color:#d34029"' : '';
  dlg(`<form id="linkopp" class="space-y-3"><h2 class="font-display font-bold text-xl">Check what Bardo read</h2><p class="text-sm text-on-surface-variant">Some details were not clear on the page. Fill the red ones, then save and find the CVs.</p>
  <div class="grid grid-cols-2 gap-3">${fld('Title', `<input class="in mt-1" name="title" required value="${esc(f.title)}"${mark('title')}>`, 'col-span-2')}${fld('Product', `<select class="in mt-1" name="product"${mark('product')}><option value="">Choose</option>${Object.entries(PRODUCT).map(([k, v]) => `<option value="${k}"${f.product === k ? ' selected' : ''}>${k} · ${v}</option>`).join('')}</select>`)}${fld('Country', `<input class="in mt-1" name="country" required value="${esc(f.country)}"${mark('country')}>`)}
  ${fld('City', `<input class="in mt-1" name="city" value="${esc(f.city || '')}">`)}${fld('Duration (months)', `<input class="in mt-1" name="duration_months" type="number" step="0.5" min="0.5" max="24" required value="${esc(f.duration_months)}">`)}${fld('Starts', `<input class="in mt-1" name="start_date" type="date" required value="${esc(f.start_date)}">`)}${fld('Apply before', `<input class="in mt-1" name="deadline" type="date" value="${esc(f.deadline || '')}">`)}
  ${fld('Skills Bardo will look for', `<input class="in mt-1" name="skills" value="${esc(f.skills || '')}">`, 'col-span-2')}${fld('Requirements and description', `<textarea class="in mt-1" name="description" rows="6">${esc(f.description || '')}</textarea>`, 'col-span-2')}</div>
  <input type="hidden" name="link" value="${esc(url)}"><div id="lopErr" class="text-error text-sm" role="alert"></div><div class="flex justify-end gap-2"><button type="button" class="btn s" data-act="dlgclose">Cancel</button><button class="btn p">Save and find CVs</button></div></form>`); };
async function saveLinkOpp(fields, r) { const { id } = await post('/api/opps', { ...fields, notify: false }); M.warn = [...(r.assumed || []).map(a => `Not on the page, assumed: ${a}`), ...(r.warnings || [])]; M.warnId = String(id); M.oppId = String(id); M.res = null; M.url = ''; await load(true); toast('Saved. Looking for CVs…'); await runOppMatch(); }
A.readlink = async () => { const url = $('#m-url').value.trim(); M.url = url; if (!url) return urlMsg('Paste a link first.', 'bg-amber-100');
  const btn = $('#m-urlbtn'); btn.disabled = true; urlMsg('Reading the page…'); let r;
  try { r = await post('/api/opps/preview', { url }) } catch (e) { btn.disabled = false; return urlMsg(esc(e.errors ? Object.values(e.errors).join(' ') : e.message), 'bg-amber-100') }
  btn.disabled = false;
  if (!r.ok) return urlMsg(`<b>Bardo could not read this page.</b> ${esc(r.reason)}<br>No problem: open the page, select everything (Ctrl/Cmd + A), copy, and paste it here.<textarea id="m-paste" class="in mt-2" rows="5" placeholder="Paste the page text"></textarea><button class="btn p mt-2" data-act="readtext">Use this text</button>`, 'bg-amber-100');
  await afterPreview(r, url) };
A.readtext = async () => { const text = $('#m-paste').value; if (text.trim().length < 40) return toast('Paste the whole page text first.'); let r; try { r = await post('/api/opps/preview', { url: $('#m-url').value.trim(), text }) } catch (e) { return toast(e.message) } await afterPreview(r, r.url) };
async function afterPreview(r, url) {
  if (r.existing) { M.oppId = String(r.existing); M.warn = null; M.res = null; await load(true); toast('This opportunity is already in Bardo. Showing its CVs.'); return runOppMatch() }
  if (r.missing.length || !r.fields.description) return oppDialog(r, r.url || url);
  urlMsg(''); await saveLinkOpp(r.fields, r) }
document.addEventListener('submit', async e => { if (e.target.id !== 'linkopp') return; e.preventDefault(); const f = e.target; try { const b = Object.fromEntries(new FormData(f)); b.duration_months = Number(b.duration_months); $('#dlg').close(); await saveLinkOpp(b, { assumed: [], warnings: [] }); } catch (x) { if (x.auth) return; toast(x.errors ? Object.values(x.errors).join(' ') : x.message) } });
const aiesecHelp = r => { const kw = Object.entries(r.skills || {}).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k); return `<div class="card p-5 mt-3"><h2 class="font-display font-bold">Look on aiesec.org too</h2><p class="text-sm text-on-surface-variant mt-1">The list above only covers opportunities saved in Bardo. aiesec.org does not let Bardo search its listings automatically, so search there with these keywords, then paste any link you like into <b>I have an opportunity</b>. Bardo will read it and tell you how well this CV fits.</p>
  <div class="mt-3">${kw.map(k => `<span class="chip g">${esc(k)}</span>`).join('') || '<span class="text-sm text-outline">No skills found yet.</span>'}</div><div class="flex gap-2 flex-wrap mt-3"><a class="btn p" href="https://aiesec.org/search" target="_blank" rel="noopener">Open aiesec.org search</a><button class="btn s" data-act="copykw" data-kw="${esc(kw.join(', '))}">Copy keywords</button></div></div>`; };
A.copykw = async a => { try { await navigator.clipboard.writeText(a.dataset.kw); toast('Keywords copied') } catch { prompt('Copy these keywords:', a.dataset.kw) } };
A.mtab = a => { M.tab = a.dataset.t; V.matching() };
A.runopp = () => runOppMatch(); A.runcv = () => runCvMatch();
async function runOppMatch() {
  if (!M.oppId) return toast('Choose an opportunity first'); M.busy = true; showRes();
  try { M.res = await api(`/api/opps/${M.oppId}/match?scope=${M.scope}&any=${M.any ? 1 : 0}`) } catch (e) { fail(e); M.res = null } M.busy = false; showRes();
}
async function runCvMatch() {
  const c = M.cv; M.busy = true; showRes();
  try { M.cvRes = await post('/api/match/profile', { ...c, anyProduct: M.any }) } catch (e) { fail(e); M.cvRes = null } M.busy = false; showRes();
}
const reasonList = rs => `<ul class="mt-2 space-y-1">${rs.map(r => `<li class="flex gap-2 text-xs"><span class="font-bold w-4 text-center ${r.ok === true ? 'text-emerald-700' : r.ok === false ? 'text-tertiary-container' : 'text-outline'}">${r.ok === true ? '✓' : r.ok === false ? '✕' : '–'}</span><span class="flex-1 text-on-surface-variant">${esc(r.text)}</span>${r.max ? `<span class="text-outline">${r.pts}/${r.max}</span>` : ''}</li>`).join('')}</ul>`;
const chips = (m, x) => `${(m || []).slice(0, 10).map(s => `<span class="chip g">${esc(s)}</span>`).join('')}${(x || []).slice(0, 6).map(s => `<span class="chip m" title="Not found in the CV">${esc(s)}</span>`).join('')}`;
const scoreBox = r => `<div class="w-16 shrink-0 text-center"><div class="font-display font-extrabold text-3xl leading-none ${r.tier === 'strong' ? 'text-emerald-700' : r.tier === 'possible' ? 'text-amber-700' : 'text-outline'}">${r.score}</div><div class="text-[11px] text-outline mt-1">out of 100</div></div>`;
function showRes() {
  const el = $('#m-res'); if (!el) return;
  if (M.busy) { el.innerHTML = '<p class="text-sm text-on-surface-variant py-6">Matching…</p>'; return }
  if (M.tab === 'opp') {
    const r = M.res; if (!r) { el.innerHTML = OPPS.some(o => o.status === 'open') ? '' : '<div class="card p-8 text-center text-sm text-on-surface-variant">Add an opportunity first. Then pick it here to see the CVs that fit.</div>'; return }
    const o = r.opp, need = [...r.skills.skills, ...r.skills.custom];
    el.innerHTML = `${M.warn && M.warn.length && String(o.id) === M.warnId ? `<div class="rounded-lg p-3 text-sm bg-amber-100 text-amber-900 mb-3"><b>Read from the aiesec.org page.</b> ${M.warn.map(esc).join('. ')}. You can correct the opportunity in Opportunities.</div>` : ''}<div class="card p-5"><div class="flex flex-wrap items-start justify-between gap-3"><div><h2 class="font-display font-bold text-lg">${esc(o.title)}</h2><p class="text-sm text-on-surface-variant">${esc(o.country)} · ${num(o.duration_months)} months · starts ${fmtD(o.start_date)} · ${o.slots_left} slot${o.slots_left === 1 ? '' : 's'} left</p></div>${pill(r.total + ' applicant' + (r.total === 1 ? '' : 's') + ' compared', 'bg-surface-container text-primary')}</div>
     <div class="mt-3 text-xs text-on-surface-variant">Skills Bardo looks for${r.skills.inferred ? ' (guessed from the description, since none were listed)' : ''}: ${need.length ? need.map(s => `<span class="chip g">${esc(s)}</span>`).join('') : 'none listed'}</div></div>
     <div class="space-y-3 mt-3">${r.results.map(x => `<div class="card p-4 flex gap-4 items-start">${scoreBox(x)}<div class="flex-1 min-w-0"><div class="flex flex-wrap items-center gap-2"><button class="font-semibold text-left hover:text-primary" data-act="open" data-id="${x.ep_id}">${esc(x.name)}</button>${pill(tierTxt(x.tier), tierCls(x.tier))}${stPill(x.status)}${x.hasCv ? '' : pill('No CV', 'bg-amber-100 text-amber-900')}</div><div class="text-xs text-on-surface-variant mt-0.5">${esc(x.university || '')} · ${esc(x.email)}</div><div class="mt-2">${chips(x.matched, x.missing)}</div>
      <details class="mt-1"><summary class="text-xs font-semibold text-primary cursor-pointer">Why this score</summary>${reasonList(x.reasons)}</details></div>
      <div class="shrink-0">${x.proposed ? pill('Proposed', 'bg-emerald-100 text-emerald-900') : x.status === 'pending_email' ? pill('Email not confirmed', 'bg-amber-100 text-amber-900') : `<button class="btn s sm" data-act="propose" data-ep="${x.ep_id}" data-opp="${o.id}" data-score="${x.score}">Propose</button>`}</div></div>`).join('') || '<div class="card p-8 text-center text-sm text-on-surface-variant">No applicant for this product is waiting for an opportunity. Try “Include applicants who chose another product”.</div>'}</div>`;
  } else {
    const r = M.cvRes; if (!r) { el.innerHTML = ''; return }
    const sk = Object.entries(r.skills).sort((a, b) => b[1] - a[1]);
    el.innerHTML = `<div class="card p-5"><h2 class="font-display font-bold text-lg">Skills found in this CV</h2><div class="mt-2">${sk.length ? sk.slice(0, 20).map(([k]) => `<span class="chip g">${esc(k)}</span>`).join('') : '<span class="text-sm text-outline">No known skills detected. Check that the text was read correctly.</span>'}</div></div>
     <div class="space-y-3 mt-3">${r.results.map(x => `<div class="card p-4 flex gap-4 items-start">${scoreBox(x)}<div class="flex-1 min-w-0"><div class="flex flex-wrap items-center gap-2"><span class="font-semibold">${esc(x.title)}</span>${pill(tierTxt(x.tier), tierCls(x.tier))}${pill(x.product, 'bg-primary-fixed text-on-primary-fixed')}</div><div class="text-xs text-on-surface-variant mt-0.5">${esc(x.city ? x.city + ', ' : '')}${esc(x.country)} · ${num(x.duration_months)} months · starts ${fmtD(x.start_date)}${x.deadline ? ' · apply before ' + fmtD(x.deadline) : ''} · ${x.slots_left} slot${x.slots_left === 1 ? '' : 's'}</div><div class="mt-2">${chips(x.matched, x.missing)}</div>
      <details class="mt-1"><summary class="text-xs font-semibold text-primary cursor-pointer">Why this score</summary>${reasonList(x.reasons)}</details>${x.link ? `<a class="text-xs text-primary font-semibold hover:underline" href="${esc(x.link)}" target="_blank" rel="noopener">Open listing</a>` : ''}</div>
      <div class="shrink-0">${M.cv.epId ? `<button class="btn s sm" data-act="propose" data-ep="${M.cv.epId}" data-opp="${x.opp_id}" data-score="${x.score}">Propose</button>` : ''}</div></div>`).join('') || '<div class="card p-8 text-center text-sm text-on-surface-variant">No open opportunity matches. Try “Include other products” or add opportunities.</div>'}</div>${M.cv.epId ? '' : '<p class="text-xs text-outline mt-3">To propose an opportunity, start from an applicant in the first field above.</p>'}`;
  }
  if (M.tab === 'cv' && M.cvRes) el.insertAdjacentHTML('beforeend', aiesecHelp(M.cvRes));
}

// ---------- teams ----------
V.team = () => {
  const ds = S.departments.map(d => { const u = d.capacity ? d.load / d.capacity : 0, col = u > .85 ? 'bg-tertiary-container' : u > .6 ? 'bg-amber-500' : 'bg-primary';
    return `<div class="card p-6"><div class="flex items-start justify-between gap-2"><div><div class="font-display font-bold text-xl">${d.id}</div><div class="text-xs text-on-surface-variant">${esc(d.name)}</div></div>${pill(d.realized + ' realized', 'bg-surface-container text-primary')}</div>
     <div class="mt-4 text-sm flex justify-between"><span class="font-semibold">Team load</span><span>${d.load} of ${d.capacity}</span></div><div class="h-2 mt-1 rounded-full bg-surface-container-high overflow-hidden"><div class="h-2 rounded-full ${col}" style="width:${Math.min(100, u * 100)}%"></div></div>
     <label class="text-xs font-semibold block mt-4">New applicants go to<select class="in mt-1" data-act-change="amode" data-id="${d.id}"><option value="auto"${d.assign_mode === 'auto' ? ' selected' : ''}>The least busy member (automatic)</option><option value="manual"${d.assign_mode === 'manual' ? ' selected' : ''}>Nobody yet: I assign them myself</option>${d.members.filter(m => m.active).map(m => `<option value="member:${m.id}"${d.assign_mode === 'member:' + m.id ? ' selected' : ''}>Always ${esc(m.name)}</option>`).join('')}</select></label>
     <label class="text-xs font-semibold block mt-4">Department email<div class="flex gap-2 mt-1"><input class="in" id="de-${d.id}" value="${esc(d.email)}" type="email"><button class="btn s sm" style="height:40px" data-act="savedept" data-id="${d.id}">Save</button></div></label>
     <div class="mt-4 space-y-3">${d.members.map(m => `<div class="flex items-center gap-3"><div class="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed grid place-items-center text-xs font-bold">${esc(m.name[0])}</div><div class="flex-1 min-w-0"><div class="text-sm font-semibold truncate ${m.active ? '' : 'line-through text-outline'}">${esc(m.name)}</div><div class="text-xs text-outline">${m.load} of ${m.capacity} active${m.late ? ` · <span class="text-tertiary-container font-bold">${m.late} late</span>` : ''}</div></div><button class="btn s sm" data-act="togglemem" data-id="${m.id}" data-v="${m.active ? 0 : 1}">${m.active ? 'Pause' : 'Resume'}</button></div>`).join('')}</div></div>` }).join('');
  const ams = TEAM.members.filter(m => m.role === 'am');
  $('#v-team').innerHTML = `${head('Teams', 'New confirmed applicants go to the department of their product, then to the member with the most free capacity. Paused members receive nobody.', '<button class="btn s" data-act="importteam">Import team</button>')}
  <div class="grid lg:grid-cols-3 gap-6">${ds}</div>
  <div class="grid lg:grid-cols-2 gap-6 items-start">
   <div class="card p-6"><h2 class="font-display font-bold text-lg">Attraction managers</h2><div class="mt-3 space-y-2">${ams.map(m => `<div class="flex items-center gap-3 text-sm"><span class="flex-1 min-w-0 truncate ${m.active ? 'font-semibold' : 'line-through text-outline'}">${esc(m.name)}</span><code class="text-xs text-outline">?am=${esc(m.code)}</code><button class="btn s sm" data-act="togglemem" data-id="${m.id}" data-v="${m.active ? 0 : 1}">${m.active ? 'Pause' : 'Resume'}</button></div>`).join('') || empty('None yet.')}</div></div>
   <form id="memform" class="card p-6 space-y-3"><h2 class="font-display font-bold text-lg">Add a team member</h2>
    <div class="grid grid-cols-2 gap-3">${fld('Name', '<input class="in mt-1" name="name" required>')}${fld('Email', '<input class="in mt-1" name="email" type="email" required>')}
    ${fld('Role', '<select class="in mt-1" name="role" id="mem-role"><option value="product">Product team member</option><option value="am">Attraction manager</option></select>')}
    <div id="mem-dept">${fld('Department', `<select class="in mt-1" name="dept_id">${S.departments.map(d => `<option>${d.id}</option>`).join('')}</select>`)}</div>
    <div id="mem-cap">${fld('Capacity (active applicants)', '<input class="in mt-1" name="capacity" type="number" min="1" max="50" value="8">')}</div></div>
    <div id="mem-err" class="text-error text-sm" role="alert"></div><button class="btn p">Add member</button></form></div>`;
  $('#mem-role').onchange = e => { const am = e.target.value === 'am'; $('#mem-dept').style.display = am ? 'none' : ''; $('#mem-cap').style.display = am ? 'none' : '' };
};
document.addEventListener('submit', async e => { if (e.target.id !== 'memform') return; e.preventDefault(); try { const r = await post('/api/team/member', Object.fromEntries(new FormData(e.target))); toast(r.code ? `Added. Personal link: /apply?am=${r.code}` : 'Member added'); await load(true) } catch (er) { $('#mem-err').textContent = er.message } });
document.addEventListener('change', async e => { const el = e.target.closest && e.target.closest('[data-act-change=amode]'); if (!el) return; await post(`/api/team/dept/${el.dataset.id}/mode`, { mode: el.value }); toast('Saved. New applicants of ' + el.dataset.id + ' will follow this rule.'); await load(true) });
A.savedept = async a => { await post('/api/team/dept/' + a.dataset.id, { email: $('#de-' + a.dataset.id).value }); toast('Department email saved'); await load(true) };
A.togglemem = async a => { await post('/api/team/member/' + a.dataset.id, { active: a.dataset.v === '1' }); await load(true) };

// ---------- automations ----------
V.auto = async () => {
  const el = $('#v-auto'); el.innerHTML = head('Automations', 'These run by themselves every morning on Vercel. You can also run any of them now.') + '<p class="text-sm text-outline">Loading…</p>';
  const a = await api('/api/automations'), DEMO = (await api('/api/demo')).loaded, on = (b, t, f) => `<span class="pill ${b ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}">${b ? t : f}</span>`;
  el.innerHTML = `${head('Automations', 'These run by themselves every morning on Vercel. You can also run any of them now.')}
  <div class="flex gap-2 flex-wrap text-sm">${on(a.mail.real, 'Real email sending is on', 'Emails are only saved in the outbox. Add RESEND_API_KEY to send them')}${on(a.mail.digest, 'Weekly digest recipient set', 'Add DIGEST_TO to receive the weekly digest')}${on(a.mail.webhook, 'Webhook connected', 'Add WEBHOOK_URL to push new applicants to Slack, Make or Zapier')}</div>
  <div class="grid md:grid-cols-2 xl:grid-cols-3 gap-4">${a.items.map(i => `<div class="card p-5 flex flex-col"><div class="flex items-start justify-between gap-2"><h2 class="font-display font-bold">${esc(i.title)}</h2>${pill(i.when, 'bg-surface-container text-primary')}</div><p class="text-sm text-on-surface-variant mt-2 flex-1">${esc(i.desc)}</p>
   <div class="text-xs text-outline mt-3">${i.last ? `Last run ${ago(i.last.ts)} ago: ${esc(i.last.detail || '')}` : 'Has not run yet'}</div><button class="btn s mt-3 self-start" data-act="runauto" data-id="${i.id}">Run now</button></div>`).join('')}</div>
  <div class="card p-5 flex flex-wrap items-center justify-between gap-3"><div class="max-w-2xl"><h2 class="font-display font-bold">Test data</h2><p class="text-sm text-on-surface-variant mt-1">Fill the platform with 70 fake applicants, 14 opportunities, an LC roster, Executive Board activities with attendance, reviews and calendar events, so you can try every page. It never sends email or writes to Google Calendar. Removing it deletes only the demo rows, never your real data.</p></div><div class="flex gap-2">${DEMO ? '<button class="btn s" data-act="cleardemo">Remove demo data</button>' : '<button class="btn p" data-act="loaddemo">Load demo data</button>'}</div></div>
  <div class="card overflow-hidden"><div class="p-6 pb-3"><h2 class="font-display font-bold text-lg">Recent runs</h2></div><div class="overflow-x-auto"><table class="w-full"><thead><tr><th>When</th><th>Automation</th><th>Result</th></tr></thead><tbody>${a.history.map(h => `<tr><td class="text-xs">${new Date(h.ts).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td class="text-xs font-semibold">${esc((a.items.find(i => i.id === h.name) || {}).title || h.name)}</td><td class="text-xs">${esc(h.detail || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="text-outline">Nothing has run yet.</td></tr>'}</tbody></table></div></div>`;
};
A.loaddemo = async a => { a.disabled = true; toast('Loading demo data…'); const r = await post('/api/demo'); toast(`Loaded ${r.applicants} applicants, ${r.opportunities} opportunities, ${r.members} LC members, ${r.activities} activities`); TMC = null; await load(true); V.auto() };
A.cleardemo = async a => { if (!confirm('Remove all demo data? Your real applicants, opportunities and members are not touched.')) return; a.disabled = true; const r = await api('/api/demo', { method: 'DELETE' }); toast(`Removed ${r.applicants} applicants, ${r.opportunities} opportunities, ${r.members} LC members`); await load(true); V.auto() };
A.runauto = async a => { a.disabled = true; const r = await post(`/api/automations/${a.dataset.id}/run`); toast(r.detail || 'Done'); V.auto() };

// ---------- outbox ----------
V.mail = async () => {
  const m = await api('/api/outbox'), K = { dept_assignment: ['To department', 'bg-primary-fixed text-on-primary-fixed'], verify: ['Confirmation', 'bg-amber-100 text-amber-900'], ep_assigned: ['To applicant', 'bg-emerald-100 text-emerald-900'], reminder: ['Reminder', 'bg-amber-100 text-amber-900'], nudge: ['Nudge', 'bg-tertiary-fixed text-on-tertiary-fixed-variant'], proposal: ['Proposal', 'bg-purple-100 text-purple-900'], opp_alert: ['Opportunity alert', 'bg-sky-100 text-sky-900'], digest: ['Digest', 'bg-gray-200 text-gray-700'], am_confirmed: ['To manager', 'bg-sky-100 text-sky-900'] };
  $('#v-mail').innerHTML = `${head('Email outbox', 'Every email Bardo sends. If real sending is not set up, they stay here only.')}<div class="space-y-3">${m.map(x => { const k = K[x.kind] || [x.kind, 'bg-gray-200 text-gray-700'];
    return `<details class="card p-4"><summary class="cursor-pointer flex flex-wrap items-center gap-2">${pill(k[0], k[1])}<b class="text-sm">${esc(x.subject)}</b><span class="text-xs text-outline ml-auto">${esc(x.to_addr)} · ${ago(x.ts)} ago · ${esc(x.delivery)}</span></summary><pre class="mt-3 text-xs whitespace-pre-wrap font-sans text-on-surface-variant">${esc(x.body)}</pre></details>` }).join('') || '<div class="card p-10 text-center text-sm text-on-surface-variant">No emails yet. They appear here when someone applies.</div>'}</div>`;
};

// ---------- start ----------
const deep = new URLSearchParams(location.search).get('ep');
load().then(async () => { try { META = await api('/api/meta') } catch {} if (deep) { const e = EPS.find(x => x.ref === deep); if (e) { go('pipeline'); openEp(e.id) } } });
