// Runs inside the chat site with the user's own session. Read-only: only GETs the site, hands chats to the background worker.
(async () => {
  const host = location.hostname;
  const adapterFile = host === 'claude.ai' ? 'claude' : /chatgpt\.com|chat\.openai\.com/.test(host) ? 'chatgpt' : null;
  if (!adapterFile) return;
  const A = await import(chrome.runtime.getURL(`adapters/${adapterFile}.js`));
  const kind = A.site.kind;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let running = false;

  async function get(path, auth) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(path, { credentials: 'include', headers: auth?.token ? { authorization: `Bearer ${auth.token}` } : {} });
      if (r.status === 429) { await sleep(30000 * (attempt + 1)); continue; }
      if (!r.ok) throw new A.AdapterError(`${path.replace(/[0-9a-f-]{36}/g, '<id>').slice(0, 80)} -> ${r.status} ${(await r.text().catch(() => '')).slice(0, 120)}`);
      return r.json();
    }
    throw new A.AdapterError('rate limited (429)');
  }

  async function sweep(reason) {
    if (running) return; running = true;
    try {
      const { account, list } = await A.discover(get);
      const key = `seen:${kind}`;
      const store = await chrome.storage.local.get(['labels', key]);
      const labels = store.labels || {}, seen = store[key] || {};
      const todo = list.filter((c) => seen[c.id] !== c.updatedAt).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      let done = 0;
      for (const c of todo) {
        const conv = await A.fetchConv(get, account, c.id, labels[account]);
        const res = await chrome.runtime.sendMessage({ type: 'ingest', conv });
        if (res?.ok) { seen[c.id] = c.updatedAt; done++; if (done % 5 === 0) await chrome.storage.local.set({ [key]: seen }); }
        await chrome.runtime.sendMessage({ type: 'progress', source: kind, account, done, total: todo.length });
        await sleep(2000); // human-like pace: one request per 2 s
      }
      await chrome.storage.local.set({ [key]: seen });
      await chrome.runtime.sendMessage({ type: 'status', state: 'ok', source: kind, org: account, reason, saved: done });
    } catch (e) {
      await chrome.runtime.sendMessage({ type: 'status', state: e instanceof A.AdapterError ? 'broken' : 'error', source: kind, error: String(e.message || e) });
    } finally { running = false; }
  }

  sweep('load');
  setInterval(() => sweep('interval'), 500 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sweep('focus'); });
})();
