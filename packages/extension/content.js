// Runs inside claude.ai with the user's own session. Read-only: only GETs claude.ai, hands chats to the background worker.
(async () => {
  const A = await import(chrome.runtime.getURL('adapters/claude.js'));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let running = false;

  async function getJson(path) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(path, { credentials: 'include' });
      if (r.status === 429) { await sleep(30000 * (attempt + 1)); continue; }
      if (!r.ok) throw new A.AdapterError(`${path.replace(/[0-9a-f-]{36}/g, '<id>')} -> ${r.status} ${(await r.text().catch(() => '')).slice(0, 120)}`);
      return r.json();
    }
    throw new A.AdapterError('rate limited (429)');
  }

  // The lastActiveOrg cookie can be stale or point at an org without chat access (403). Try it first, then every org the account lists.
  async function findOrgAndList() {
    const m = document.cookie.match(/(?:^|; )lastActiveOrg=([^;]+)/);
    const tried = [];
    if (m) tried.push(decodeURIComponent(m[1]));
    try {
      const orgs = await getJson('/api/organizations');
      if (Array.isArray(orgs)) for (const o of orgs) if (o?.uuid && !tried.includes(o.uuid) && (!o.capabilities || o.capabilities.includes('chat'))) tried.push(o.uuid);
    } catch (e) { if (!tried.length) throw e; }
    let last;
    for (const org of tried) {
      try { return { org, list: A.parseList(await getJson(A.listUrl(org))) }; } catch (e) { last = e; }
    }
    throw last || new A.AdapterError('no organization found');
  }

  async function sweep(reason) {
    if (running) return; running = true;
    try {
      const { org, list } = await findOrgAndList();
      const { labels = {}, seen = {} } = await chrome.storage.local.get(['labels', 'seen']);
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
