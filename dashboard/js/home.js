import { api, h, icon, chatCard, sourceName, dot, ago } from './lib.js';

export async function home(root) {
  const [hl, rec, going] = await Promise.all([api('/health'), api('/chats?limit=8&sort=updated'), api('/chats?limit=60&sort=updated')]);
  const inProgress = going.filter((c) => c.stepTotal && c.stepCur && c.stepCur < c.stepTotal).slice(0, 3);
  const sweep = h('button', { class: 'btn sm', onclick: async (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = 'Sweeping…'; await api('/sweep', {}); home(root); } }, 'Sweep now');
  root.replaceChildren(h('div', { class: 'page' },
    h('h1', {}, 'Home'), h('p', { class: 'sub' }, 'Everything you have said to an AI, kept on this computer.'),
    h('div', { class: 'hero-row' },
      h('div', { class: 'stat' }, h('div', { class: 'n' }, hl.chats.toLocaleString()), h('div', { class: 'l' }, 'chats saved')),
      h('div', { class: 'stat' }, h('div', { class: 'n' }, hl.messages.toLocaleString()), h('div', { class: 'l' }, 'messages searchable')),
      h('div', { class: 'stat' }, h('div', { class: 'n' }, hl.today.toLocaleString()), h('div', { class: 'l' }, 'new messages today'))),
    h('div', { class: 'src-row' }, hl.sources.map((s) => h('div', { class: 'src-pill', title: s.lastError || '' }, dot(s.kind), sourceName(s.kind), h('span', { class: 'muted mono' }, `${s.chats}`),
      h('span', { class: 'dot ' + (s.lastError ? 'bad' : 'ok'), title: s.lastError ? 'Error: ' + s.lastError : 'Last sync ' + (ago(s.lastOk) || 'never') }))), sweep),
    inProgress.length ? [h('h2', {}, 'Pick up where you left off'), h('div', { class: 'cards', style: 'margin-bottom:26px' }, inProgress.map((c) => chatCard(c, { onSelect: () => (location.hash = '#/chat/' + c.id) })))] : null,
    h('h2', {}, 'Recent'),
    h('div', { class: 'cards' }, rec.map((c) => chatCard(c, { onSelect: () => (location.hash = '#/chat/' + c.id) }))),
    h('p', { style: 'margin-top:18px' }, h('a', { class: 'btn', href: '#/library' }, 'Open the Library', icon('arrow')))));
}
