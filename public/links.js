'use strict';
// Bardo dashboard, part 4: Links (the LC's shared bookmarks: forms, drives, training, partners, calendar…)
const LK = { q: '', cat: '' };
const TM_CAL = 'https://calendar.google.com/calendar/u/0/r?cid=Y18yNzU4NWU4NGJiOTEzMTc0ODQyODg4MDE3MmFmNmE1NzIwZTg0NzE5ZTJkN2ZiMjBlOTY3OTY2MjFjNDNhYzRjQGdyb3VwLmNhbGVuZGFyLmdvb2dsZS5jb20';
const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } };
V.links = async () => {
  const el = $('#v-links'); if (!el.innerHTML) el.innerHTML = head('Links', '', '') + '<p class="text-sm text-outline">Loading…</p>';
  const d = await api('/api/links'), all = d.items, cats = d.categories; LK.cats = cats; LK.items = all;
  const q = LK.q.toLowerCase(), rows = all.filter(l => (!LK.cat || l.category === LK.cat) && (!q || (l.title + ' ' + l.url + ' ' + (l.notes || '')).toLowerCase().includes(q)));
  const item = l => `<div class="card p-4 flex items-start gap-3"><div class="w-10 h-10 rounded-lg bg-primary-fixed text-on-primary-fixed grid place-items-center flex-none"><span class="ms">${l.pinned ? 'push_pin' : 'link'}</span></div>
    <div class="min-w-0 flex-1"><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" class="font-semibold text-sm hover:underline break-words">${esc(l.title)}</a><div class="text-xs text-outline truncate">${esc(host(l.url))}</div>${l.notes ? `<p class="text-xs text-on-surface-variant mt-1 whitespace-pre-line">${esc(l.notes)}</p>` : ''}</div>
    <div class="flex gap-1 flex-none"><button class="btn s sm" style="padding:0;width:34px;justify-content:center" data-act="copylink" data-id="${l.id}" aria-label="Copy the link to ${esc(l.title)}"><span class="ms">content_copy</span></button><button class="btn s sm" style="padding:0;width:34px;justify-content:center" data-act="editlink" data-id="${l.id}" aria-label="Edit ${esc(l.title)}"><span class="ms">edit</span></button></div></div>`;
  const groups = [['Pinned', rows.filter(l => l.pinned)], ...Object.entries(cats).map(([k, n]) => [n, rows.filter(l => !l.pinned && l.category === k)])].filter(g => g[1].length);
  el.innerHTML = head('Links', 'The addresses your team uses every day. Anyone with the dashboard key can open them from here.', '<button class="btn p" data-act="addlink"><span class="ms">add_link</span>Add link</button>') +
    `<div class="flex flex-wrap gap-2"><input id="lk-q" class="in" style="flex:1 1 220px;max-width:360px" placeholder="Search links" value="${esc(LK.q)}" aria-label="Search links"><select id="lk-cat" class="in" style="width:auto" aria-label="Category"><option value="">All categories</option>${Object.entries(cats).map(([k, n]) => `<option value="${k}"${LK.cat === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>` +
    (groups.length ? groups.map(([n, ls]) => `<section class="space-y-2"><h2 class="font-display font-bold text-sm text-secondary uppercase tracking-wide mt-2">${esc(n)}</h2><div class="grid md:grid-cols-2 xl:grid-cols-3 gap-3">${ls.map(item).join('')}</div></section>`).join('')
      : `<div class="card p-8 text-center text-sm text-on-surface-variant">${all.length ? 'No link matches your search.' : 'No links yet. Add the ones your team keeps asking for.'}${all.length ? '' : '<div class="mt-4"><button class="btn s" data-act="addtmcal">Add the TM Google Calendar</button></div>'}</div>`);
  const qi = $('#lk-q'); qi.oninput = () => { LK.q = qi.value; clearTimeout(LK.t); LK.t = setTimeout(async () => { await V.links(); const n = $('#lk-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length) }, 250) };
  $('#lk-cat').onchange = e => { LK.cat = e.target.value; V.links() };
};
const linkForm = (l = {}) => `<form id="linkform" data-id="${l.id || ''}" class="space-y-3"><h2 class="font-display font-bold text-xl">${l.id ? 'Edit link' : 'Add a link'}</h2>
  ${fld('Name', `<input class="in mt-1" name="title" required value="${esc(l.title || '')}" placeholder="Recruitment form">`)}${fld('Web address', `<input class="in mt-1" name="url" required inputmode="url" value="${esc(l.url || '')}" placeholder="https://…">`)}
  ${fld('Category', `<select class="in mt-1" name="category">${Object.entries(LK.cats).map(([k, n]) => `<option value="${k}"${(l.category || 'other') === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`)}${fld('Note (optional)', `<textarea class="in mt-1" name="notes" rows="2">${esc(l.notes || '')}</textarea>`)}
  <label class="text-sm flex gap-2 items-center"><input type="checkbox" name="pinned"${l.pinned ? ' checked' : ''}> Pin to the top</label><div id="lkErr" class="text-error text-sm" role="alert"></div>
  <div class="flex justify-between gap-2">${l.id ? `<button type="button" class="btn s" data-act="dellink" data-id="${l.id}">Delete</button>` : '<span></span>'}<div class="flex gap-2"><button type="button" class="btn s" data-act="dlgclose">Cancel</button><button class="btn p">Save</button></div></div></form>`;
A.addlink = () => dlg(linkForm());
A.editlink = a => dlg(linkForm(LK.items.find(l => l.id == a.dataset.id)));
A.dellink = async a => { if (!confirm('Delete this link?')) return; await api('/api/links/' + a.dataset.id, { method: 'DELETE' }); $('#dlg').close(); toast('Deleted'); V.links() };
A.copylink = async a => { const l = LK.items.find(x => x.id == a.dataset.id); try { await navigator.clipboard.writeText(l.url); toast('Link copied') } catch { prompt('Copy this link:', l.url) } };
A.addtmcal = async () => { await post('/api/links', { title: 'TM team calendar (Google Calendar)', url: TM_CAL, category: 'tools', pinned: true, notes: 'The shared TM calendar. Add it to your own Google Calendar from here.' }); toast('Added'); V.links() };
document.addEventListener('submit', async e => { if (e.target.id !== 'linkform') return; e.preventDefault(); const f = e.target, b = Object.fromEntries(new FormData(f)); b.pinned = f.pinned.checked;
  try { if (f.dataset.id) await post('/api/links/' + f.dataset.id, b); else await post('/api/links', b); $('#dlg').close(); toast('Saved'); V.links() } catch (x) { if (!x.auth) $('#lkErr').textContent = x.errors ? Object.values(x.errors).join(' ') : x.message } });
