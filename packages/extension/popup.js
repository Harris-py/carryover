const $ = (id) => document.getElementById(id);
$('eid').textContent = chrome.runtime.id;
(async () => {
  const s = await chrome.storage.local.get(null);
  const st = s['status:claude'] || s['status:chatgpt'], ob = Object.keys(s.outbox || {}).length;
  $('st').textContent = !s.token ? 'Not paired yet.' : st ? `${st.state === 'ok' ? 'Saved' : st.state}${st.error ? ': ' + st.error : ''} · ${ob} waiting to send` : 'Open claude.ai to start saving.';
  $('lab').value = Object.values(s.labels || {})[0] || '';
  $('save').onclick = async () => {
    const upd = {}; if ($('tok').value) upd.token = $('tok').value.trim();
    if ($('lab').value && st?.org) upd.labels = { ...(s.labels || {}), [st.org]: $('lab').value };
    await chrome.storage.local.set(upd); window.close();
  };
})();

$('ins').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!/^https:\/\/(claude\.ai|chatgpt\.com|chat\.openai\.com)\//.test(tab?.url || '')) { $('st').textContent = 'Open a claude.ai or ChatGPT tab first.'; return; }
  chrome.tabs.sendMessage(tab.id, { type: 'insert-handoff', id: 'latest' }); window.close();
};
