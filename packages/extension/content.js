// Runs inside claude.ai with the user's own session. Read-only: only GETs claude.ai, hands chats to the background worker.
(async () => {
  const A = await import(chrome.runtime.getURL('adapters/claude.js'));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let running = false;

  async function getJson(path) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(path, { credentials: 'include' });
      if (r.status === 429) { await sleep(30000 * (attempt + 1)); continue; }
      if (!r.ok) throw new A.AdapterError(`${path} -> ${r.status}`);
      return r.json();
    }
    throw new A.AdapterError('rate limited (429)');
  }

  async function findOrg() {
    const m = document.cookie.match(/(?:^|; )lastActiveOrg=([^;]+)/);
    if (m) return decodeURIComponent(m[1]);
    const orgs = await getJson('/api/organizations');
    if (!Array.isArray(orgs) || !orgs[0]?.uuid) throw new A.AdapterError('cannot determine organization');
    return orgs[0].uuid;
  }

  async function sweep(reason) {
    if (running) return; running = true;
    try {
      const org = await findOrg();
      const { labels = {}, seen = {} } = await chrome.storage.local.get(['labels', 'seen']);
      const list = A.parseList(await getJson(A.listUrl(org)));
      const todo = list.filter((c) => seen[c.uuid] !== c.updatedAt).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      let done = 0;
      for (const c of todo) {
        const conv = A.normalize(await getJson(A.chatUrl(org, c.uuid)), { org, label: labels[org] });
        const res = await chrome.runtime.sendMessage({ type: 'ingest', conv });
        if (res?.ok) { seen[c.uuid] = c.updatedAt; done++; if (done % 5 === 0) await chrome.storage.local.set({ seen }); }
        await chrome.runtime.sendMessage({ type: 'progress', source: 'claude', org, done, total: todo.length });
        await sleep(2000); // human-like pace: one request per 2 s
      }
      await chrome.storage.local.set({ seen });
      await chrome.runtime.sendMessage({ type: 'status', state: 'ok', source: 'claude', org, reason, saved: done });
    } catch (e) {
      await chrome.runtime.sendMessage({ type: 'status', state: e instanceof A.AdapterError ? 'broken' : 'error', source: 'claude', error: String(e.message || e) });
    } finally { running = false; }
  }

  sweep('load');
  setInterval(() => sweep('interval'), 500 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sweep('focus'); });
})();
