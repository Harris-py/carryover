import { api, h, dot, sourceName } from './lib.js';

export function openPalette() {
  if (document.querySelector('.scrim')) return;
  let items = [], idx = 0, timer;
  const input = h('input', { placeholder: 'Search chats, or jump to…', 'aria-label': 'Search', autocomplete: 'off' });
  const ul = h('ul', { role: 'listbox' });
  const nav = [['Home', '#/home'], ['Library', '#/library'], ['Map', '#/map'], ['Pins & Ideas', '#/pins'], ['Projects', '#/projects']];
  const close = () => { scrim.remove(); removeEventListener('keydown', key, true); };
  const go = (it) => { close(); location.hash = it.href; };
  const draw = () => {
    ul.replaceChildren(...items.map((it, i) => h('li', { class: i === idx ? 'on' : '', role: 'option', onclick: () => go(it), onmousemove: () => { idx = i; [...ul.children].forEach((c, j) => c.classList.toggle('on', j === i)); } },
      it.source ? dot(it.source) : null, h('span', { class: 't' }, it.label), it.source ? h('span', { class: 'muted mono' }, sourceName(it.source)) : h('span', { class: 'muted mono' }, 'Go to'))));
    ul.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const run = async () => {
    const q = input.value.trim();
    if (!q) { items = nav.map(([label, href]) => ({ label, href })); idx = 0; return draw(); }
    const hits = await api('/search?limit=20&q=' + encodeURIComponent(q));
    const seen = new Set(); items = [];
    for (const x of hits) if (!seen.has(x.chatId)) { seen.add(x.chatId); items.push({ label: x.title, source: x.source, href: '#/chat/' + x.chatId }); }
    items = items.slice(0, 8); if (!items.length) items = [{ label: `Search the Library for “${q}”`, href: '#/library' }]; idx = 0; draw();
  };
  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(idx + 1, items.length - 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(idx - 1, 0); draw(); }
    else if (e.key === 'Enter' && items[idx]) { e.preventDefault(); go(items[idx]); }
  };
  const scrim = h('div', { class: 'scrim', onclick: (e) => e.target === scrim && close() },
    h('div', { class: 'pal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search' }, input, ul,
      h('div', { class: 'hint' }, h('span', {}, h('kbd', {}, '↑'), ' ', h('kbd', {}, '↓'), ' move'), h('span', {}, h('kbd', {}, '↵'), ' open'), h('span', {}, h('kbd', {}, 'esc'), ' close'))));
  document.body.append(scrim); addEventListener('keydown', key, true);
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 160); });
  input.focus(); run();
}
