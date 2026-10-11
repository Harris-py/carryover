export const token = document.querySelector('meta[name=carryover-token]').content;
export const api = async (path, body) => {
  const r = await fetch('/api' + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
};

// Chat text is untrusted: everything is built with DOM nodes and textContent, never innerHTML.
export const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'data') Object.assign(e.dataset, v); else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
};

const ICONS = {
  search: 'M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM21 21l-4.3-4.3',
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  library: 'M4 4h4v16H4zM10 4h4v16h-4zM17 5l3.5 1-4 14-3.5-1z',
  map: 'M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  pin: 'M12 17v5M8 3h8l-1 7 3 3H6l3-3z',
  note: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  folder: 'M3 6h6l2 2h10v11H3z',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  send: 'M4 12l16-8-6 16-3-7z',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  code: 'M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14',
  back: 'M19 12H5M11 6l-6 6 6 6',
};
export const icon = (name) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ICONS[name] || ''); s.append(p);
  return s;
};

export const SOURCE = { claude: 'Claude', chatgpt: 'ChatGPT', 'claude-code': 'Claude Code', codex: 'Codex', gemini: 'Gemini' };
export const sourceName = (k) => SOURCE[k] || k;
export const dot = (k) => h('span', { class: 'dot', data: { s: k } });

export function ago(t) {
  if (!t) return '';
  const s = (Date.now() - new Date(t)) / 1000;
  if (s < 90) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago';
  if (s < 86400 * 7) return Math.round(s / 86400) + ' d ago';
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
export function dayGroup(t) {
  if (!t) return 'Undated';
  const d = new Date(t), now = new Date(), start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((start(now) - start(d)) / 86400000);
  if (diff <= 0) return 'Today'; if (diff === 1) return 'Yesterday'; if (diff < 7) return 'This week'; if (diff < 31) return 'This month';
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export const toast = (msg) => { document.querySelector('.toast')?.remove(); const t = h('div', { class: 'toast', role: 'status' }, msg); document.body.append(t); setTimeout(() => t.remove(), 3500); };

export async function copy(text, okMsg = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(okMsg); } catch { toast('Could not copy. Select the text and copy it by hand.'); }
}

export async function sendHandoff(id, target, step) {
  const r = await api('/handoff', { chatId: id, step: step || undefined });
  window.open((target === 'chatgpt' ? 'https://chatgpt.com/' : 'https://claude.ai/new') + '?carryover=' + r.id, '_blank', 'noopener');
  toast(`Opened ${target === 'chatgpt' ? 'ChatGPT' : 'Claude'} with ~${r.tokens} tokens. Nothing is sent until you press Send.`);
}

/** Wraps matches of the query words in <mark>, built with text nodes. */
export function highlight(text, query) {
  const words = [...new Set((query.match(/"[^"]+"|[^\s"]+/g) || []).map((w) => w.replace(/"/g, '')).filter((w) => w.length > 1 && !/^(AND|OR|NOT)$/.test(w)))];
  if (!words.length) return [text];
  const re = new RegExp('(' + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  return text.split(re).map((part, i) => (i % 2 ? h('mark', {}, part) : part));
}

/* tiny safe markdown: fenced code, headings, lists, paragraphs, **bold**, `code`, [text](http link) */
function inline(text) {
  const out = []; const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g; let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] != null) out.push(h('code', {}, m[1])); else if (m[2] != null) out.push(h('b', {}, m[2]));
    else out.push(h('a', { href: m[4], target: '_blank', rel: 'noopener noreferrer' }, m[3]));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
export function md(text) {
  const frag = document.createDocumentFragment();
  for (const [i, seg] of String(text).split(/```/).entries()) {
    if (i % 2) { frag.append(h('pre', {}, h('code', {}, seg.replace(/^[^\n]*\n/, '').replace(/\n$/, '')))); continue; }
    for (const block of seg.split(/\n{2,}/)) {
      const b = block.trim(); if (!b) continue;
      const lines = b.split('\n');
      if (/^#{1,4}\s/.test(b) && lines.length === 1) frag.append(h('h4', {}, inline(b.replace(/^#+\s*/, ''))));
      else if (lines.every((l) => /^\s*[-*]\s+/.test(l))) frag.append(h('ul', {}, lines.map((l) => h('li', {}, inline(l.replace(/^\s*[-*]\s+/, ''))))));
      else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) frag.append(h('ol', {}, lines.map((l) => h('li', {}, inline(l.replace(/^\s*\d+[.)]\s+/, ''))))));
      else frag.append(h('p', {}, lines.flatMap((l, j) => (j ? [h('br'), ...inline(l)] : inline(l)))));
    }
  }
  return frag;
}

export function chatCard(c, { compact = false, selected = false, query = '', onSelect, onPin } = {}) {
  const meta = h('div', { class: 'meta' }, dot(c.source), h('span', { class: 'who' }, sourceName(c.source)), h('span', {}, '·'), h('span', {}, ago(c.updatedAt)),
    c.messages != null ? [h('span', {}, '·'), h('span', {}, `${c.messages} messages`)] : null);
  const chips = [];
  if (c.stepTotal) chips.push(h('span', { class: 'chip acc' }, c.stepCur ? `Step ${c.stepCur} of ${c.stepTotal}` : `${c.stepTotal} steps`, ' ',
    c.stepCur ? h('span', { class: 'prog' }, h('i', { style: `width:${Math.round((c.stepCur / c.stepTotal) * 100)}%` })) : null));
  if (c.hasCode) chips.push(h('span', { class: 'chip' }, icon('code'), 'Code'));
  if (c.pinned) chips.push(h('span', { class: 'chip' }, icon('pin'), 'Pinned'));
  const acts = h('div', { class: 'acts' },
    onPin ? h('button', { class: 'btn ghost sm', title: c.pinned ? 'Unpin' : 'Pin', 'aria-label': c.pinned ? 'Unpin' : 'Pin', onclick: (e) => { e.stopPropagation(); onPin(c); } }, icon('pin')) : null,
    h('a', { class: 'btn ghost sm', href: '#/chat/' + c.id, title: 'Open', 'aria-label': 'Open', onclick: (e) => e.stopPropagation() }, icon('arrow')));
  const title = h('h3', {}, highlight(c.title || '(untitled)', query));
  const el = h('div', { class: 'card' + (compact ? ' compact' : '') + (selected ? ' sel' : ''), role: 'button', tabindex: '0', 'data-id': c.id,
    onclick: () => onSelect?.(c), onkeydown: (e) => { if (e.key === 'Enter') location.hash = '#/chat/' + c.id; else if (e.key === ' ') { e.preventDefault(); onSelect?.(c); } } },
    compact ? h('div', { class: 'crow' }, dot(c.source), title, h('span', { class: 'muted mono' }, ago(c.updatedAt)), acts)
      : [acts, meta, title, c.snippet ? h('div', { class: 'snip' }, highlight(c.snippet, query)) : c.summary ? h('p', {}, c.summary) : null,
        chips.length ? h('div', { class: 'foot' }, chips) : null]);
  return el;
}
