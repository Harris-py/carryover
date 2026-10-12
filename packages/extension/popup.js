const DASH = 'http://127.0.0.1:7720';
const el = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [n, v] of Object.entries(a)) n === 'class' ? (e.className = v) : n.startsWith('on') ? e.addEventListener(n.slice(2), v) : e.setAttribute(n, v); e.append(...k.flat().filter((x) => x != null && x !== false)); return e; };
const main = document.getElementById('main');
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const SITES = [['claude', 'Claude'], ['chatgpt', 'ChatGPT']];

async function health(token) {
  if (!token) return null;
  try { const r = await fetch(DASH + '/api/health', { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(1500) }); return r.ok ? await r.json() : { error: r.status === 401 ? 'token rejected' : 'error ' + r.status }; }
  catch { return { down: true }; }
}

async function draw() {
  const s = await chrome.storage.local.get(null);
  const hl = await health(s.token);
  const rdot = document.getElementById('rdot'), rtxt = document.getElementById('rtxt');
  rdot.className = 'dot ' + (hl && !hl.down && !hl.error ? 'ok' : 'bad');
  rtxt.textContent = !s.token ? 'not paired' : hl?.down ? 'app not running' : hl?.error ? hl.error : 'running';
  const waiting = Object.keys(s.outbox || {}).length;
  const kids = [];

  if (!s.token || hl?.error === 'token rejected') {
    const tok = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Paste token', 'aria-label': 'Daemon token' });
    kids.push(el('div', { class: 'card' },
      el('div', { class: 'step' }, el('i', {}, '1'), el('p', {}, 'Start Carryover on your computer, then run ', el('code', {}, 'carryover pair ' + chrome.runtime.id))),
      el('div', { class: 'step', style: 'margin-top:8px' }, el('i', {}, '2'), el('p', {}, 'Paste the token it prints (also in ', el('code', {}, '~/.carryover/token'), ').')),
      el('div', { style: 'margin-top:10px' }, el('label', {}, 'Token'), tok),
      el('button', { class: 'btn pri', style: 'width:100%;margin-top:10px', onclick: async () => { if (tok.value.trim()) { await chrome.storage.local.set({ token: tok.value.trim() }); draw(); } } }, 'Connect')));
  } else {
    if (hl?.down) kids.push(el('div', { class: 'card empty' }, 'The Carryover app is not running, so chats are waiting here (' + waiting + '). Start it with ', el('code', {}, 'carryover daemon'), '.'));
    for (const [k, name] of SITES) {
      const st = s['status:' + k]; const prog = s.progress?.source === k && Date.now() - (s.progressAt || 0) < 15000 ? s.progress : null;
      const state = !st ? 'idle' : st.state === 'ok' ? 'ok' : 'bad';
      const label = !st ? 'Open ' + name + ' to start' : st.state === 'ok' ? (prog ? `Saving ${prog.done} of ${prog.total}…` : 'Up to date · ' + ago(st.at)) : 'Needs attention';
      kids.push(el('div', { class: 'card' }, el('div', { class: 'site' }, el('span', { class: 'dot ' + (state === 'ok' ? 'ok' : state === 'bad' ? 'bad' : '') }), el('span', { class: 'n' }, name), el('span', { class: 's' }, label)),
        prog ? el('div', { class: 'bar' }, el('i', { style: `width:${Math.round((prog.done / Math.max(1, prog.total)) * 100)}%` })) : null,
        st && st.state !== 'ok' ? el('div', { class: 'err' }, st.error || 'Something went wrong.') : null));
    }
    if (hl && !hl.down && !hl.error) kids.push(el('div', { class: 'foot' }, el('span', {}, `${hl.chats.toLocaleString()} chats saved`), el('span', {}, waiting ? `${waiting} waiting to send` : 'nothing waiting')));
    kids.push(el('div', { class: 'acts' },
      el('button', { class: 'btn pri wide', onclick: () => chrome.tabs.create({ url: DASH }) }, 'Open Carryover'),
      el('button', { class: 'btn', onclick: insert }, 'Insert latest handoff'),
      el('button', { class: 'btn', onclick: search }, 'Search chats')));
    const lab = el('input', { placeholder: 'e.g. Claude · uni', 'aria-label': 'Account name', value: Object.values(s.labels || {})[0] || '' });
    const org = (s['status:claude'] || s['status:chatgpt'])?.org;
    kids.push(el('details', {}, el('summary', {}, 'Settings'), el('div', {},
      el('div', {}, el('label', {}, 'Name for this account'), lab),
      el('button', { class: 'btn', onclick: async () => { if (org && lab.value) await chrome.storage.local.set({ labels: { ...(s.labels || {}), [org]: lab.value } }); window.close(); } }, 'Save name'),
      el('div', {}, el('label', {}, 'Shortcuts'), el('span', {}, el('kbd', {}, 'Alt+Shift+K'), ' search  ', el('kbd', {}, 'Alt+Shift+C'), ' copy handoff')),
      el('div', {}, el('label', {}, 'Extension id'), el('code', {}, chrome.runtime.id)),
      el('button', { class: 'btn', onclick: async () => { await chrome.storage.local.remove('token'); draw(); } }, 'Disconnect'))));
  }
  main.replaceChildren(...kids);
}

async function activeTab() { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return t; }
const okSite = (t) => /^https:\/\/(claude\.ai|chatgpt\.com|chat\.openai\.com)\//.test(t?.url || '');
async function insert() { const t = await activeTab(); if (!okSite(t)) return flash('Open a claude.ai or ChatGPT tab first.'); chrome.tabs.sendMessage(t.id, { type: 'insert-handoff', id: 'latest' }); window.close(); }
async function search() { const t = await activeTab(); if (!okSite(t)) return flash('Open a claude.ai or ChatGPT tab first.'); chrome.tabs.sendMessage(t.id, { type: 'open-search' }); window.close(); }
function flash(msg) { main.prepend(el('div', { class: 'card err', style: 'margin:0' }, msg)); }

draw();
