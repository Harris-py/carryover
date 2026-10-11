// Insert side. Puts a handoff into the claude.ai message box. It NEVER presses Send; you do.
(() => {
  const api = (path, body) => chrome.runtime.sendMessage({ type: 'api', path, body });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function toast(text, action) {
    document.getElementById('carryover-toast')?.remove();
    const d = document.createElement('div'); d.id = 'carryover-toast';
    d.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#131315;color:#fff;font:13px system-ui;padding:10px 14px;border-radius:10px;max-width:340px;box-shadow:0 8px 24px rgba(0,0,0,.3)';
    d.textContent = text;
    if (action) { const b = document.createElement('button'); b.textContent = action.label; b.style.cssText = 'margin-left:10px;padding:2px 8px'; b.onclick = action.run; d.append(b); }
    document.body.append(d); setTimeout(() => d.remove(), 12000);
  }

  async function findBox() {
    for (let i = 0; i < 40; i++) {
      const el = document.querySelector('#prompt-textarea') || document.querySelector('div.ProseMirror[contenteditable="true"]') || document.querySelector('[contenteditable="true"][role="textbox"]') || document.querySelector('rich-textarea .ql-editor');
      if (el) return el; await sleep(250);
    }
    return null;
  }

  // ProseMirror ignores plain value changes; a real paste event goes through its own handler (and claude.ai turns big pastes into an attachment).
  function pasteInto(box, text) {
    box.focus();
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return sleep(400).then(() => (box.innerText || '').length > 20 || !!document.querySelector('[data-testid*="file"], [data-testid*="attachment"]'));
  }

  async function insertHandoff(id) {
    const res = await api('/handoff/' + id);
    if (!res?.ok) return toast('Carryover: ' + (res?.error || 'no handoff found'));
    const { markdown, title } = res.data;
    const box = await findBox();
    const ok = box && (await pasteInto(box, markdown));
    if (ok) return toast(`Carryover inserted "${title.slice(0, 40)}". Check it, then press Send yourself.`);
    try { await navigator.clipboard.writeText(markdown); toast('Could not fill the box automatically. The handoff is on your clipboard: paste it with Cmd/Ctrl+V.'); }
    catch { toast('Could not insert or copy automatically.', { label: 'Copy', run: () => navigator.clipboard.writeText(markdown) }); }
  }

  async function copyCurrent() {
    const gpt = /chatgpt\.com|chat\.openai\.com/.test(location.hostname);
    const m = location.pathname.match(gpt ? /^\/c\/([\w-]+)/ : /^\/chat\/([\w-]+)/);
    if (!m) return toast('Open a saved chat first.');
    const found = await api(`/chat-by-remote?kind=${gpt ? 'chatgpt' : 'claude'}&remote=${m[1]}`);
    if (!found?.ok) return toast('This chat is not saved yet. Wait for the next sweep.');
    const h = await api('/handoff', { chatId: found.data.id });
    if (!h?.ok) return toast('Carryover: ' + h?.error);
    const hd = await api('/handoff/' + h.data.id);
    const copy = () => navigator.clipboard.writeText(hd.data.markdown).then(() => toast(`Handoff copied (~${h.data.tokens} tokens).`));
    copy().catch(() => toast(`Handoff ready (~${h.data.tokens} tokens).`, { label: 'Copy', run: copy }));
  }

  window.__carryover = { findBox, pasteInto, toast };

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'insert-handoff') insertHandoff(msg.id);
    if (msg.type === 'copy-handoff') copyCurrent();
  });
  const id = new URLSearchParams(location.search).get('carryover');
  if (id) insertHandoff(id);
})();
