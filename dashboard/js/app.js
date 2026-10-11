const token = document.querySelector('meta[name=carryover-token]').content;
const api = async (path, body) => {
  const r = await fetch('/api' + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
};
// Chat text is untrusted: build DOM with textContent only, never innerHTML.
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k === 'class' ? (e.className = v) : k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
};
const view = document.getElementById('view');
const show = (...kids) => view.replaceChildren(...kids.flat().filter((k) => k != null));
const ago = (t) => { if (!t) return ''; const s = (Date.now() - new Date(t)) / 1000; return s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'; };
const PAGES = { home: 'Home', inbox: 'Inbox', pins: 'Pins & Ideas', projects: 'Projects' };

const chatRow = (c, extra) => h('a', { class: 'row', href: '#/chat/' + c.id },
  h('span', { class: 'chip' }, c.source), h('span', { class: 't' }, (c.pinned ? '📌 ' : '') + (c.title || '(untitled)')),
  extra || h('span', { class: 'muted mono' }, `${c.messages ?? ''} msgs · ${ago(c.updatedAt)}`));

async function home() {
  const [hl, rc, pins] = await Promise.all([api('/health'), api('/recent?limit=8'), api('/chats?pinned=1&limit=6')]);
  const sweep = h('button', { onclick: async (e) => { e.target.disabled = true; await api('/sweep', {}); route(); } }, 'Sweep now');
  show(
    h('div', { class: 'grid' },
      h('div', { class: 'tile' }, h('h3', {}, 'Chats saved'), h('div', { class: 'big' }, hl.chats.toLocaleString()), h('div', { class: 'muted' }, hl.messages.toLocaleString() + ' messages')),
      h('div', { class: 'tile' }, h('h3', {}, 'Messages today'), h('div', { class: 'big' }, hl.today), sweep),
      hl.sources.map((s) => h('div', { class: 'tile' }, h('h3', {}, h('span', { class: 'dot' + (s.lastError ? ' bad' : s.incomplete ? ' warn' : '') }), `${s.kind} · ${s.label || s.account}`),
        h('div', {}, `${s.chats} chats`), h('div', { class: 'muted mono' }, s.lastError ? 'error: ' + s.lastError : 'last ok ' + (ago(s.lastOk) || 'never') + ' ago' + (s.incomplete ? ` · ${s.incomplete} incomplete` : ''))))),
    h('h2', { style: 'margin-top:28px' }, 'Recent'), h('div', { class: 'list' }, rc.map((c) => chatRow({ ...c, messages: c.messages }))),
    pins.length ? [h('h2', { style: 'margin-top:28px' }, 'Pinned'), h('div', { class: 'list' }, pins.map((c) => chatRow(c)))] : null);
}

async function inbox() {
  const state = { source: '', sort: 'updated' };
  const hl = await api('/health');
  const list = h('div', { class: 'list' });
  const load = async () => {
    const cs = await api(`/chats?limit=200&sort=${state.sort}${state.source ? '&source=' + state.source : ''}`);
    list.replaceChildren(...(cs.length ? cs.map((c) => chatRow(c)) : [h('div', { class: 'row muted' }, 'No chats yet. Run `carryover sweep`.')]));
  };
  const src = h('select', { onchange: (e) => { state.source = e.target.value; load(); } }, h('option', { value: '' }, 'All sources'), [...new Set(hl.sources.map((s) => s.kind))].map((k) => h('option', { value: k }, k)));
  const sort = h('select', { onchange: (e) => { state.sort = e.target.value; load(); } }, [['updated', 'Newest'], ['oldest', 'Oldest'], ['title', 'Title'], ['size', 'Longest']].map(([v, l]) => h('option', { value: v }, l)));
  show(h('h2', {}, 'Inbox'), h('div', { class: 'bar' }, src, sort), list); await load();
}

const state = { all: false };
async function reader(id) {
  const [{ chat, messages }, bundle] = await Promise.all([api('/chat/' + id), api(`/chat/${id}/bundle?format=brief`)]);
  const act = (name, label) => h('button', { onclick: async () => { await api(`/chat/${id}/${name}`, {}); route(); } }, label);
  const stepIn = h('input', { type: 'number', min: 1, placeholder: 'step', style: 'width:70px;padding:6px' });
  const step = () => (stepIn.value ? `&step=${Number(stepIn.value)}` : '');
  const target = h('select', {}, h('option', { value: 'claude' }, 'Claude'), h('option', { value: 'chatgpt' }, 'ChatGPT'));
  const send = h('button', { class: 'pri', onclick: async (e) => {
    const r = await api('/handoff', { chatId: id, step: Number(stepIn.value) || undefined });
    window.open((target.value === 'chatgpt' ? 'https://chatgpt.com/' : 'https://claude.ai/new') + '?carryover=' + r.id, '_blank', 'noopener');
    e.target.textContent = `Opened (~${r.tokens} tok). Nothing is sent until you press Send.`; } }, 'Continue on…');
  const copy = (fmt, label) => h('button', { onclick: async (e) => { const b = await api(`/chat/${id}/bundle?format=${fmt}${step()}`); await navigator.clipboard.writeText(b.markdown); e.target.textContent = `Copied (~${b.tokens} tok)`; } }, label);
  show(
    h('div', { class: 'bar' }, h('a', { href: '#/inbox' }, '← Inbox')),
    h('h2', {}, chat.title || '(untitled)'),
    h('div', { class: 'bar' }, h('span', { class: 'chip' }, `${chat.source} · ${chat.account}`), h('span', { class: 'muted mono' }, `${messages.length} messages · brief ≈ ${bundle.tokens} tokens`),
      chat.url ? h('a', { href: chat.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open on platform') : null,
      act('pin', chat.pinned ? 'Unpin' : 'Pin'), act('archive', 'Archive'), send, h('span', { class: 'muted' }, 'I am on step'), stepIn, copy('handoff', 'Copy handoff'), copy('brief', 'Copy brief'), copy('full', 'Copy full'), copy('compact', 'Copy compact'),
      chat.source === 'claude-code' ? h('button', { onclick: () => navigator.clipboard.writeText('claude --resume ' + chat.remote_id) }, 'Copy resume cmd') : null),
    messages.length > 300 ? h('div', { class: 'bar' }, h('button', { onclick: () => { state.all = true; route(); } }, `Showing last 300 of ${messages.length}. Show all`)) : null,
    (state.all ? messages : messages.slice(-300)).map((m) => h('div', { class: 'msg ' + m.role }, h('div', { class: 'who' }, m.role + (m.created_at ? ' · ' + m.created_at.slice(0, 16).replace('T', ' ') : '')), h('pre', {}, m.text))));
}

async function pinsPage() {
  const [pins, ideas] = await Promise.all([api('/pins'), api('/ideas')]);
  const title = h('input', { type: 'search', placeholder: 'Idea title' }); const body = h('textarea', { rows: 2, placeholder: 'Details', style: 'flex:1;min-width:240px' });
  show(h('h2', {}, 'Pins & Ideas'),
    h('div', { class: 'bar' }, title, body, h('button', { class: 'pri', onclick: async () => { if (title.value) { await api('/write', { kind: 'idea', title: title.value, body: body.value }); route(); } } }, 'Add idea')),
    h('div', { class: 'grid' }, pins.map((p) => h('a', { class: 'tile', href: p.chatId ? '#/chat/' + p.chatId : '#/pins', style: 'text-decoration:none;color:inherit' }, h('h3', {}, 'Pin'), h('div', {}, p.title || p.note || ''))),
      ideas.map((i) => h('div', { class: 'tile' }, h('h3', {}, 'Idea' + (i.project ? ' · ' + i.project : '')), h('b', {}, i.title), h('div', { class: 'muted' }, i.body)))));
}

async function projects() {
  const ps = await api('/projects');
  show(h('h2', {}, 'Projects'), ps.length ? h('div', { class: 'grid' }, ps.map((p) => {
    const ta = h('textarea', { rows: 4, style: 'width:100%' }); ta.value = p.coreNote || '';
    return h('div', { class: 'tile' }, h('h3', {}, p.name + ` · ${p.chats} chats`), h('div', { class: 'muted' }, 'Core note (loaded by wake_up)'), ta,
      h('button', { onclick: (e) => api('/write', { kind: 'core_note', project: p.name, note: ta.value }).then(() => (e.target.textContent = 'Saved')) }, 'Save'));
  })) : h('p', { class: 'muted' }, 'No projects yet. They appear when a source assigns chats to one (Claude web projects) or you create one via the MCP remember tool.'));
}

async function searchPage(q) {
  const hits = await api('/search?limit=30&q=' + encodeURIComponent(q));
  show(h('h2', {}, `Search: ${q}`), h('div', { class: 'list' }, hits.length ? hits.map((x) =>
    h('a', { class: 'row', href: '#/chat/' + x.chatId, style: 'flex-wrap:wrap' }, h('span', { class: 'chip' }, x.source), h('span', { class: 't' }, x.title), h('span', { class: 'chip' }, x.role), h('div', { class: 'snip', style: 'flex-basis:100%' }, x.snippet))) : [h('div', { class: 'row muted' }, 'No matches')]));
}

async function route() {
  const [, page = 'home', arg] = location.hash.split('/');
  document.getElementById('nav').replaceChildren(...Object.entries(PAGES).map(([k, l]) => h('a', { href: '#/' + k, class: k === page ? 'on' : '' }, l)));
  try {
    if (page === 'chat') await reader(arg); else if (page === 'inbox') await inbox(); else if (page === 'pins') await pinsPage();
    else if (page === 'projects') await projects(); else if (page === 'search') await searchPage(decodeURIComponent(arg || '')); else await home();
  } catch (e) { show(h('div', { class: 'tile' }, h('b', {}, 'Something failed'), h('div', { class: 'muted' }, e.message))); }
}
addEventListener('hashchange', () => { state.all = false; route(); });
const q = document.getElementById('q');
q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && q.value.trim()) location.hash = '#/search/' + encodeURIComponent(q.value.trim()); });
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); q.focus(); q.select(); } });
document.getElementById('theme').onclick = () => { const r = document.documentElement; const t = (r.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark' ? 'light' : 'dark'; r.dataset.theme = t; try { localStorage.theme = t; } catch {} };
try { if (localStorage.theme) document.documentElement.dataset.theme = localStorage.theme; } catch {}
route();
