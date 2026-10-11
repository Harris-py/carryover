import { api, h, icon, chatCard, dayGroup, ago, sourceName, dot, md, copy, sendHandoff, toast } from './lib.js';

const S = (() => { try { return JSON.parse(localStorage.libState || '{}'); } catch { return {}; } })();
const state = { source: S.source || '', filter: '', sort: S.sort || 'updated', density: S.density || 'cards', q: '', sel: null };
const save = () => { try { localStorage.libState = JSON.stringify({ source: state.source, sort: state.sort, density: state.density }); } catch {} };

export async function library(root, params) {
  if (params.source !== undefined) state.source = params.source;
  const health = await api('/health');
  const narrow = () => matchMedia('(max-width:1180px)').matches;
  const list = h('div', { class: 'cards' });
  const prev = h('aside', { class: 'lib-prev', 'aria-label': 'Preview' });
  let timer, token = 0, items = [];

  const seg = (opts, key, after) => h('div', { class: 'seg', role: 'group' }, opts.map(([v, l]) => h('button', { class: state[key] === v ? 'on' : '', 'aria-pressed': String(state[key] === v),
    onclick: (e) => { state[key] = v; save(); [...e.currentTarget.parentNode.children].forEach((b) => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-pressed', String(b === e.currentTarget)); }); after(); } }, l)));
  const srcs = [['', 'All'], ...[...new Set(health.sources.map((s) => s.kind))].map((k) => [k, sourceName(k)])];
  const search = h('input', { class: 'field', type: 'search', placeholder: 'Search every chat…', 'aria-label': 'Search chats', oninput: (e) => { state.q = e.target.value; clearTimeout(timer); timer = setTimeout(load, 220); } });
  search.value = state.q;
  const sort = h('select', { class: 'field', 'aria-label': 'Sort', onchange: (e) => { state.sort = e.target.value; save(); load(); } },
    [['updated', 'Newest'], ['oldest', 'Oldest'], ['title', 'Title'], ['size', 'Longest']].map(([v, l]) => h('option', { value: v, selected: state.sort === v }, l)));
  const filters = h('div', { class: 'seg' }, [['', 'Everything'], ['process', 'In progress'], ['code', 'With code'], ['pinned', 'Pinned']].map(([v, l]) =>
    h('button', { class: state.filter === v ? 'on' : '', onclick: (e) => { state.filter = v; [...e.currentTarget.parentNode.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget)); load(); } }, l)));

  async function pinToggle(c) { await api(`/chat/${c.id}/pin`, {}); toast(c.pinned ? 'Unpinned' : 'Pinned'); load(); }
  function select(c) {
    if (narrow()) { location.hash = '#/chat/' + c.id; return; }
    state.sel = c.id; list.querySelectorAll('.card').forEach((el) => el.classList.toggle('sel', el.dataset.id == c.id)); showPreview(c.id);
  }
  function render(rows, query) {
    list.replaceChildren();
    if (!rows.length) { list.append(h('div', { class: 'empty' }, query ? `Nothing matches “${query}”.` : 'No chats here yet. Open claude.ai or ChatGPT with the extension on, or run “carryover sweep”.')); return; }
    let lastGroup = '';
    for (const c of rows) {
      const g = state.sort === 'updated' && !query ? dayGroup(c.updatedAt) : '';
      if (g && g !== lastGroup) { list.append(h('div', { class: 'day' }, g)); lastGroup = g; }
      list.append(chatCard(c, { compact: state.density === 'compact', selected: state.sel === c.id, query, onSelect: select, onPin: pinToggle }));
    }
  }
  async function load() {
    const my = ++token;
    list.replaceChildren(...[1, 2, 3, 4].map(() => h('div', { class: 'skel' })));
    let rows;
    if (state.q.trim()) {
      const hits = await api(`/search?limit=40&q=${encodeURIComponent(state.q)}${state.source ? '&source=' + state.source : ''}`);
      const seen = new Map(); for (const x of hits) if (!seen.has(x.chatId)) seen.set(x.chatId, x);
      rows = [...seen.values()].map((x) => ({ id: x.chatId, title: x.title, source: x.source, updatedAt: x.updatedAt, snippet: x.snippet }));
    } else {
      rows = await api(`/chats?limit=300&sort=${state.sort}${state.source ? '&source=' + state.source : ''}${state.filter === 'pinned' ? '&pinned=1' : ''}`);
      if (state.filter === 'process') rows = rows.filter((c) => c.stepTotal);
      if (state.filter === 'code') rows = rows.filter((c) => c.hasCode);
    }
    if (my !== token) return;
    items = rows; render(rows, state.q.trim());
    if (!narrow() && rows.length && !rows.some((r) => r.id === state.sel)) { state.sel = rows[0].id; list.querySelector('.card')?.classList.add('sel'); showPreview(rows[0].id); }
    if (!rows.length) prev.replaceChildren();
  }
  async function showPreview(id) {
    prev.replaceChildren(h('div', { class: 'skel' }));
    let p; try { p = await api(`/chat/${id}/preview`); } catch (e) { prev.replaceChildren(h('div', { class: 'empty' }, e.message)); return; }
    if (state.sel !== id) return;
    const target = h('select', { class: 'field', 'aria-label': 'Continue in' }, h('option', { value: 'claude' }, 'Claude'), h('option', { value: 'chatgpt' }, 'ChatGPT'));
    const cur = p.plan?.current ?? '';
    prev.replaceChildren(h('div', { class: 'prev' },
      h('div', { class: 'meta', style: 'display:flex;gap:8px;align-items:center;color:var(--ink-3);font-size:12.5px' }, dot(p.source), h('span', {}, sourceName(p.source)), h('span', {}, '·'), h('span', {}, ago(p.updatedAt)), h('span', {}, '·'), h('span', {}, `${p.messages} messages`)),
      h('h2', {}, p.title),
      p.summary ? [h('div', { class: 'lab' }, 'You asked'), h('div', { class: 'block' }, p.summary)] : null,
      p.latest ? [h('div', { class: 'lab' }, 'Where it ended'), h('div', { class: 'block' }, p.latest)] : null,
      p.plan ? [h('div', { class: 'lab' }, p.plan.current ? `Process · step ${p.plan.current} of ${p.plan.items.length}` : 'Process'),
        h('ol', { class: 'steps' }, p.plan.items.map((it) => h('li', { class: p.plan.current === it.n ? 'cur' : p.plan.current && it.n < p.plan.current ? 'done' : '' }, h('b', {}, it.n), it.text)))] : null,
      h('div', { class: 'lab' }, 'Last messages'),
      p.recent.map((m) => h('div', { class: 'pv-msg ' + m.role }, md(m.text.length >= 420 ? m.text + '…' : m.text))),
      h('div', { class: 'acts-col' },
        h('a', { class: 'btn pri', href: '#/chat/' + id }, 'Open', icon('arrow')),
        target, h('button', { class: 'btn', onclick: () => sendHandoff(id, target.value, cur) }, icon('send'), cur ? `Continue at step ${cur}` : 'Continue elsewhere'),
        h('button', { class: 'btn', onclick: async () => copy((await api(`/chat/${id}/bundle?format=handoff${cur ? '&step=' + cur : ''}`)).markdown, 'Handoff copied') }, icon('copy'), 'Copy handoff'))));
  }

  root.replaceChildren(h('div', { class: 'lib' },
    h('section', { class: 'lib-list' },
      h('h1', {}, state.source ? sourceName(state.source) : 'Library'), h('p', { class: 'sub' }, `${health.chats.toLocaleString()} chats saved on this computer`),
      h('div', { class: 'bar' }, h('div', { class: 'search' }, icon('search'), search), seg(srcs, 'source', load)),
      h('div', { class: 'bar' }, filters, sort, h('span', { style: 'flex:1' }),
        seg([['cards', 'Cards'], ['compact', 'Compact']], 'density', () => render(items, state.q.trim()))),
      list),
    prev));
  load();
}
