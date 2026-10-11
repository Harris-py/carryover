import { api, h, icon, sourceName, dot } from './lib.js';
import { home } from './home.js';
import { library } from './library.js';
import { reader } from './reader.js';
import { board, projects } from './board.js';
import { openPalette } from './palette.js';

const main = document.getElementById('main'), nav = document.getElementById('nav'), srcs = document.getElementById('srcs');
const PAGES = [['home', 'Home', 'home'], ['library', 'Library', 'library'], ['map', 'Map', 'map'], ['pins', 'Pins & Ideas', 'pin'], ['projects', 'Projects', 'folder']];

async function drawSide(page, source) {
  nav.replaceChildren(...PAGES.map(([k, l, ic]) => h('a', { href: '#/' + k, class: k === page && !source ? 'on' : '', 'aria-current': k === page ? 'page' : null }, icon(ic), l)));
  try {
    const hl = await api('/health'); const by = {};
    for (const s of hl.sources) by[s.kind] = (by[s.kind] || 0) + s.chats;
    srcs.replaceChildren(...Object.entries(by).map(([k, n]) => h('button', { class: 'src-link' + (source === k ? ' on' : ''), onclick: () => (location.hash = '#/library/' + k) }, dot(k), sourceName(k), h('span', { class: 'count' }, n))));
  } catch {}
}

async function route() {
  const [, page = 'home', arg] = location.hash.split('/');
  const source = page === 'library' ? arg || '' : '';
  drawSide(page === 'chat' ? 'library' : page, source);
  document.title = 'Carryover';
  main.scrollTop = 0;
  try {
    if (page === 'chat') await reader(main, arg);
    else if (page === 'library') await library(main, { source });
    else if (page === 'map') await (await import('./map.js')).mapPage(main);
    else if (page === 'pins') await board(main);
    else if (page === 'projects') await projects(main);
    else await home(main);
  } catch (e) { main.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty' }, 'Something went wrong: ' + e.message))); }
}
addEventListener('hashchange', route);
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); } });
document.getElementById('searchbtn').onclick = openPalette;
document.getElementById('theme').onclick = () => {
  const r = document.documentElement; const dark = (r.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark';
  r.dataset.theme = dark ? 'light' : 'dark'; try { localStorage.theme = r.dataset.theme; } catch {}
};
try { if (localStorage.theme) document.documentElement.dataset.theme = localStorage.theme; } catch {}
route();
