// Talks to the local daemon. If it is off, chats wait in an outbox and are retried.
const DAEMON = 'http://127.0.0.1:7720';
const get = (k) => chrome.storage.local.get(k).then((r) => r[k]);

async function post(conv) {
  const token = await get('token');
  if (!token) throw new Error('not paired');
  const r = await fetch(`${DAEMON}/api/ingest`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(conv) });
  if (r.status === 400) return { ok: true, dropped: true }; // daemon rejected the shape; retrying cannot help
  if (!r.ok) throw new Error(`daemon ${r.status}`);
  return { ok: true };
}

async function queue(conv) {
  const outbox = (await get('outbox')) || {};
  outbox[`${conv.source.account}:${conv.remoteId}`] = conv; // newest version per chat only
  await chrome.storage.local.set({ outbox });
}

async function flush() {
  const outbox = (await get('outbox')) || {};
  for (const [k, conv] of Object.entries(outbox)) {
    try { await post(conv); delete outbox[k]; } catch { break; }
  }
  await chrome.storage.local.set({ outbox });
  return Object.keys(outbox).length;
}

function badge(state) {
  const map = { ok: ['', '#1B7F3B'], queued: ['…', '#9A6700'], broken: ['!', '#B3261E'], error: ['!', '#B3261E'] };
  const [text, color] = map[state] || ['', '#888'];
  chrome.action.setBadgeText({ text }); chrome.action.setBadgeBackgroundColor({ color });
}

async function api(path, init) {
  const token = await get('token');
  if (!token) throw new Error('not paired');
  const r = await fetch(DAEMON + '/api' + path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `daemon ${r.status}`);
  return r.json();
}

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== 'copy-handoff' && cmd !== 'open-search') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: cmd === 'open-search' ? 'open-search' : 'copy-handoff' }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  (async () => {
    if (msg.type === 'ingest') {
      try { await post(msg.conv); reply({ ok: true }); } catch { await queue(msg.conv); badge('queued'); reply({ ok: true, queued: true }); }
    } else if (msg.type === 'status') {
      await chrome.storage.local.set({ [`status:${msg.source}`]: { ...msg, at: Date.now() } });
      badge(msg.state === 'ok' && (await flush()) > 0 ? 'queued' : msg.state); reply({});
    } else if (msg.type === 'progress') {
      await chrome.storage.local.set({ progress: msg, progressAt: Date.now() }); reply({});
    } else if (msg.type === 'api') {
      try { reply({ ok: true, data: await api(msg.path, msg.body ? { method: 'POST', body: JSON.stringify(msg.body) } : undefined) }); } catch (e) { reply({ ok: false, error: String(e.message || e) }); }
    } else reply({});
  })();
  return true;
});

chrome.alarms.create('flush', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (a) => { if (a.name === 'flush' && (await flush()) === 0) badge('ok'); });
