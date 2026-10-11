import { api, h, icon, md, ago, dot, sourceName, copy, sendHandoff } from './lib.js';

export async function reader(root, id) {
  const [p, { chat, messages }] = await Promise.all([api(`/chat/${id}/preview`), api(`/chat/${id}`)]);
  let shown = 150;
  const thread = h('div', { class: 'thread' });
  const draw = () => {
    thread.replaceChildren();
    const start = Math.max(0, messages.length - shown);
    if (start > 0) thread.append(h('button', { class: 'btn', onclick: () => { shown += 300; draw(); } }, `Show ${Math.min(start, 300)} earlier of ${start} hidden messages`));
    for (const m of messages.slice(start)) {
      if (m.role !== 'user' && m.role !== 'assistant') continue;
      thread.append(h('div', { class: 'm ' + m.role },
        h('div', { class: 'who' }, m.role === 'user' ? 'You' : sourceName(chat.source) + (m.created_at ? '' : ''), m.created_at ? ` · ${new Date(m.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''),
        m.thinking ? h('details', { class: 'think' }, h('summary', {}, 'Thinking'), h('div', {}, m.thinking)) : null,
        h('div', { class: 'body' }, md(m.text))));
    }
  };
  draw();
  const target = h('select', { class: 'field', 'aria-label': 'Continue in' }, h('option', { value: 'claude' }, 'Claude'), h('option', { value: 'chatgpt' }, 'ChatGPT'));
  const step = h('input', { class: 'field', type: 'number', min: 1, placeholder: 'auto', 'aria-label': 'Current step', value: p.plan?.current ?? '' });
  const fmt = h('select', { class: 'field', 'aria-label': 'Copy as' }, [['handoff', 'Handoff'], ['brief', 'Brief'], ['compact', 'Compact'], ['full', 'Full chat']].map(([v, l]) => h('option', { value: v }, l)));
  const rail = h('aside', { class: 'rail' },
    h('div', { class: 'panel' }, h('h2', {}, 'Continue elsewhere'),
      h('div', { class: 'row' }, target),
      h('div', { class: 'row' }, h('span', { class: 'muted', style: 'font-size:13px' }, 'I am on step'), step),
      h('div', { class: 'row' }, h('button', { class: 'btn pri', style: 'flex:1;justify-content:center', onclick: () => sendHandoff(id, target.value, Number(step.value) || 0) }, icon('send'), 'Send handoff')),
      h('div', { class: 'muted', style: 'font-size:12.5px' }, 'Opens the site with the handoff typed in. You press Send.')),
    h('div', { class: 'panel' }, h('h2', {}, 'Copy'),
      h('div', { class: 'row' }, fmt, h('button', { class: 'btn', onclick: async () => { const b = await api(`/chat/${id}/bundle?format=${fmt.value}${step.value ? '&step=' + step.value : ''}`); copy(b.markdown, `Copied ~${b.tokens} tokens`); } }, icon('copy'))),
      chat.source === 'claude-code' ? h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => copy('claude --resume ' + chat.remote_id) }, 'Copy resume command')) : null),
    p.plan ? h('div', { class: 'panel' }, h('h2', {}, 'Process'), h('ol', { class: 'steps' }, p.plan.items.map((it) => h('li', { class: p.plan.current === it.n ? 'cur' : p.plan.current && it.n < p.plan.current ? 'done' : '' }, h('b', {}, it.n), it.text)))) : null,
    h('div', { class: 'panel' }, h('h2', {}, 'Details'), h('div', { class: 'muted', style: 'font-size:13px;line-height:1.7' },
      `${messages.length} messages`, h('br'), `Source: ${sourceName(chat.source)} · ${chat.account}`, h('br'), `Updated ${ago(chat.updated_at)}`,
      chat.url ? [h('br'), h('a', { href: chat.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open on the original site')] : null)),
    h('div', { class: 'row', style: 'display:flex;gap:8px' },
      h('button', { class: 'btn sm', onclick: async () => { await api(`/chat/${id}/pin`, {}); location.reload(); } }, icon('pin'), chat.pinned ? 'Unpin' : 'Pin'),
      h('button', { class: 'btn sm', onclick: async () => { await api(`/chat/${id}/archive`, {}); location.hash = '#/library'; } }, 'Archive')));
  root.replaceChildren(h('div', { class: 'reader' },
    h('div', { class: 'r-head' },
      h('a', { class: 'btn ghost sm', href: '#/library' }, icon('back'), 'Library'),
      h('h1', {}, p.title),
      p.summary ? h('p', { class: 'lede' }, p.summary) : null),
    thread, rail));
  document.title = p.title + ' · Carryover';
}
