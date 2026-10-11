// In-site helpers, all inside a closed shadow root so the site's CSS cannot touch them.
//  Alt+Shift+K  search overlay        @@  pick a saved chat -> inserts its brief      ;;  pick a snippet
//  select text  -> save as idea / pin / snippet                  limit banner -> continue elsewhere
// Read-only toward the site: nothing is sent, deleted or renamed. Inserting only fills the box.
(() => {
  if (window.__carryoverHelpers) return; window.__carryoverHelpers = true;
  const api = (path, body) => chrome.runtime.sendMessage({ type: 'api', path, body });
  const $ = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [n, v] of Object.entries(a)) n.startsWith('on') ? e.addEventListener(n.slice(2), v) : e.setAttribute(n, v); e.append(...k.flat().filter((x) => x != null)); return e; };
  const host = $('div'); host.style.cssText = 'all:initial;position:fixed;z-index:2147483646;top:0;left:0;width:0;height:0';
  const root = host.attachShadow({ mode: 'closed' });
  root.append($('style', {}, `
    :host{all:initial}*{box-sizing:border-box;font:13.5px/1.45 system-ui,-apple-system,sans-serif}
    .c{--bg:#fff;--ink:#1b1b1a;--mut:#6b6a65;--line:#e1ded4;--sel:#f0eee7;--acc:#1f6f5c}
    @media(prefers-color-scheme:dark){.c{--bg:#1b1b19;--ink:#ecebe6;--mut:#9a988f;--line:#34332f;--sel:#2a2a27;--acc:#5db59e}}
    .pal{position:fixed;top:12vh;left:50%;translate:-50% 0;width:min(560px,92vw);background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.28);overflow:hidden}
    .pal input{width:100%;border:0;border-bottom:1px solid var(--line);padding:14px 16px;background:none;color:inherit;font-size:15px;outline:none}
    ul{list-style:none;margin:0;padding:6px;max-height:46vh;overflow:auto}li{padding:7px 10px;border-radius:8px;cursor:pointer;display:flex;gap:10px;align-items:baseline}
    li.on{background:var(--sel)}li b{font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}li span{color:var(--mut);font-size:12px;white-space:nowrap}
    .hint{padding:7px 14px;border-top:1px solid var(--line);color:var(--mut);font-size:12px}
    .drop{position:fixed;width:min(420px,90vw);background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 36px rgba(0,0,0,.25)}
    .pop{position:fixed;display:flex;gap:2px;background:#1b1b1a;border-radius:9px;padding:3px;box-shadow:0 6px 20px rgba(0,0,0,.3)}
    .pop button{background:none;border:0;color:#fff;padding:4px 10px;border-radius:6px;cursor:pointer}.pop button:hover{background:#3a3a37}
    .ban{position:fixed;right:16px;bottom:16px;width:min(340px,92vw);background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:14px;padding:14px;box-shadow:0 12px 36px rgba(0,0,0,.25)}
    .ban p{margin:4px 0 10px;color:var(--mut)}.ban button,.ban select{padding:5px 11px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:inherit;cursor:pointer;margin-right:6px}
    .ban .pri{background:var(--ink);color:var(--bg);border-color:var(--ink)}.x{float:right;border:0!important;background:none!important;color:var(--mut)!important;margin:0!important}
  `));
  const layer = $('div', { class: 'c' }); root.append(layer);
  document.documentElement.append(host);
  const ui = () => window.__carryover;
  const toast = (m) => ui()?.toast?.(m);

  /* ---------- generic list popup (search overlay, @@ and ;; dropdowns) ---------- */
  let active = null;
  const closeActive = () => { active?.close(); active = null; };
  function listUI({ placeholder, load, onPick, anchor, withInput }) {
    closeActive();
    let items = [], idx = 0, timer;
    const ul = $('ul'); const input = withInput ? $('input', { placeholder, autocomplete: 'off', spellcheck: 'false' }) : null;
    const box = withInput ? $('div', { class: 'pal' }, input, ul, $('div', { class: 'hint' }, '↑ ↓ move · Enter inserts a brief · Shift+Enter opens in Carryover · Esc closes')) : $('div', { class: 'drop' }, ul);
    if (anchor) { box.style.left = Math.max(8, Math.min(anchor.left, innerWidth - 440)) + 'px'; box.style.bottom = (innerHeight - anchor.top + 8) + 'px'; }
    const draw = () => ul.replaceChildren(...(items.length ? items.map((it, i) => $('li', { class: i === idx ? 'on' : '', onmousedown: (e) => { e.preventDefault(); pick(it, e.shiftKey); } }, $('b', {}, it.title), $('span', {}, it.meta || ''))) : [$('li', {}, $('span', {}, 'Nothing found'))]));
    const refresh = async (q) => { items = await load(q); idx = 0; draw(); };
    const pick = (it, shift) => { closeActive(); onPick(it, shift); };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeActive(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); idx = Math.min(idx + 1, items.length - 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); idx = Math.max(idx - 1, 0); draw(); }
      else if ((e.key === 'Enter' || e.key === 'Tab') && items[idx]) { e.preventDefault(); e.stopPropagation(); pick(items[idx], e.shiftKey); }
    };
    layer.append(box); addEventListener('keydown', key, true);
    if (input) { input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => refresh(input.value), 180); }); setTimeout(() => input.focus(), 0); document.addEventListener('mousedown', outside, true); }
    function outside(e) { if (!e.composedPath().includes(host)) closeActive(); }
    active = { dropdown: !withInput, close() { box.remove(); removeEventListener('keydown', key, true); document.removeEventListener('mousedown', outside, true); }, refresh };
    refresh('');
    return active;
  }

  const chatItems = async (q) => {
    const r = q.trim() ? await api('/search?limit=20&q=' + encodeURIComponent(q)) : await api('/recent?limit=8');
    if (!r?.ok) { toast('Carryover: ' + (r?.error || 'daemon not reachable')); return []; }
    const seen = new Set(), out = [];
    for (const x of r.data) { const id = x.chatId ?? x.id; if (seen.has(id)) continue; seen.add(id); out.push({ id, title: x.title || '(untitled)', meta: x.source }); }
    return out.slice(0, 8);
  };
  async function insertBrief(item) {
    const b = await api(`/chat/${item.id}/bundle?format=brief`);
    if (!b?.ok) return toast('Carryover: ' + b?.error);
    const box = await ui().findBox();
    if (box && (await ui().pasteInto(box, b.data.markdown))) toast(`Inserted "${item.title.slice(0, 40)}" (~${b.data.tokens} tokens). Press Send yourself.`);
    else { await navigator.clipboard.writeText(b.data.markdown).catch(() => {}); toast('Could not fill the box. The brief is on your clipboard.'); }
  }
  const openSearch = () => listUI({ placeholder: 'Search all your saved chats…', withInput: true, load: chatItems,
    onPick: (it, shift) => (shift ? window.open(`http://127.0.0.1:7720/#/chat/${it.id}`, '_blank', 'noopener') : insertBrief(it)) });

  /* ---------- @@ chats and ;; snippets typed in the message box ---------- */
  document.addEventListener('input', async (e) => {
    const box = e.target?.closest?.('[contenteditable="true"], textarea'); if (!box) return;
    const text = box.value ?? box.innerText ?? '';
    const m = text.match(/(@@|;;)([\w-]*)$/); if (!m) { if (active?.dropdown) closeActive(); return; }
    const [trig, kind, q] = [m[0], m[1], m[2]];
    const r = box.getBoundingClientRect();
    const eraseTrigger = () => { box.focus(); for (let i = 0; i < trig.length; i++) document.execCommand('delete'); };
    if (kind === '@@') {
      const a = listUI({ load: () => chatItems(q), anchor: { left: r.left, top: r.top }, onPick: async (it) => { eraseTrigger(); await insertBrief(it); } });
      a.refresh();
    } else {
      listUI({ anchor: { left: r.left, top: r.top }, load: async () => { const s = await api('/snippets'); return (s?.data || []).filter((x) => x.name.startsWith(q)).map((x) => ({ title: ';;' + x.name, meta: x.body.slice(0, 40), body: x.body })); },
        onPick: async (it) => { eraseTrigger(); await ui().pasteInto(box, it.body); } });
    }
  }, true);

  /* ---------- selection popover: idea / pin / snippet ---------- */
  let pop = null;
  document.addEventListener('mouseup', (e) => {
    if (e.composedPath().includes(host)) return;
    setTimeout(() => {
      pop?.remove(); pop = null;
      const sel = getSelection(); const t = sel?.toString().trim(); if (!t || t.length < 3 || sel.rangeCount === 0) return;
      const r = sel.getRangeAt(0).getBoundingClientRect(); if (!r.width) return;
      const save = (kind) => async () => {
        pop?.remove(); pop = null;
        if (kind === 'snippet') { const name = prompt('Snippet name (you will type ;;name):'); if (!name) return; const res = await api('/write', { kind: 'snippet', name, body: t }); return toast(res?.ok ? `Saved. Type ;;${res.data.name} in any box.` : 'Carryover: ' + res?.error); }
        const m = location.pathname.match(/^\/(?:chat|c)\/([\w-]+)/);
        const site = /chatgpt|openai/.test(location.hostname) ? 'chatgpt' : 'claude';
        let chatId; if (m) { const f = await api(`/chat-by-remote?kind=${site}&remote=${m[1]}`); chatId = f?.data?.id; }
        const res = kind === 'idea' ? await api('/write', { kind: 'idea', title: t.slice(0, 70), body: t }) : await api('/write', { kind: 'pin', note: t.slice(0, 500), chatId });
        toast(res?.ok ? (kind === 'idea' ? 'Saved as an idea.' : 'Pinned.') : 'Carryover: ' + res?.error);
      };
      pop = $('div', { class: 'pop' }, $('button', { onmousedown: (ev) => ev.preventDefault(), onclick: save('idea') }, 'Idea'), $('button', { onmousedown: (ev) => ev.preventDefault(), onclick: save('pin') }, 'Pin'), $('button', { onmousedown: (ev) => ev.preventDefault(), onclick: save('snippet') }, 'Snippet'));
      pop.style.left = Math.max(8, Math.min(r.left, innerWidth - 220)) + 'px'; pop.style.top = Math.max(8, r.top - 40) + 'px'; layer.append(pop);
    }, 10);
  });
  document.addEventListener('mousedown', (e) => { if (pop && !e.composedPath().includes(host)) { pop.remove(); pop = null; } }, true);

  /* ---------- limit banner ---------- */
  const LIMIT = /(reached|hit|exceeded)\s+(your|the)\b[^.\n]{0,50}\blimit|usage limit|out of (free )?messages|limit will reset|message limit/i;
  let banner = null, dismissed = false, lastUrl = location.href;
  function checkLimit() {
    if (location.href !== lastUrl) { lastUrl = location.href; dismissed = false; banner?.remove(); banner = null; }
    if (dismissed || banner) return;
    const box = document.querySelector('#prompt-textarea, div.ProseMirror[contenteditable="true"]');
    const zones = [...document.querySelectorAll('[role="alert"], [role="status"]')].map((n) => n.innerText || '');
    const near = box?.closest('form, fieldset')?.parentElement?.innerText?.slice(0, 700) || '';
    if (![...zones, near].some((t) => LIMIT.test(t))) return;
    const m = location.pathname.match(/^\/(?:chat|c)\/([\w-]+)/);
    const site = /chatgpt|openai/.test(location.hostname) ? 'chatgpt' : 'claude';
    const target = $('select', {}, $('option', { value: 'claude' }, 'Claude'), $('option', { value: 'chatgpt' }, 'ChatGPT')); target.value = site === 'claude' ? 'chatgpt' : 'claude';
    const go = async (copyOnly) => {
      if (!m) return toast('Open the chat first so it can be saved.');
      const f = await api(`/chat-by-remote?kind=${site}&remote=${m[1]}`);
      if (!f?.ok) return toast('This chat is not saved yet. It will be after the next sweep (about 8 minutes), or keep this tab open.');
      const h = await api('/handoff', { chatId: f.data.id }); if (!h?.ok) return toast('Carryover: ' + h?.error);
      if (copyOnly) { const hd = await api('/handoff/' + h.data.id); await navigator.clipboard.writeText(hd.data.markdown).catch(() => {}); return toast(`Handoff copied (~${h.data.tokens} tokens).`); }
      window.open((target.value === 'chatgpt' ? 'https://chatgpt.com/' : 'https://claude.ai/new') + '?carryover=' + h.data.id, '_blank', 'noopener');
    };
    banner = $('div', { class: 'ban' }, $('button', { class: 'x', onclick: () => { dismissed = true; banner.remove(); banner = null; } }, '✕'), $('b', {}, 'Looks like you hit a limit'),
      $('p', {}, 'Carry this chat over with where you are in it. Opens a new chat with the handoff typed in; you press Send.'), target, $('button', { class: 'pri', onclick: () => go(false) }, 'Continue'), $('button', { onclick: () => go(true) }, 'Copy'));
    layer.append(banner);
  }
  let t; new MutationObserver(() => { clearTimeout(t); t = setTimeout(checkLimit, 1500); }).observe(document.body, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'open-search') openSearch(); });
  addEventListener('keydown', (e) => { if (e.altKey && e.shiftKey && e.code === 'KeyK') { e.preventDefault(); openSearch(); } }, true);
})();
