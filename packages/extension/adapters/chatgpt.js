// ChatGPT adapter. Uses the web app's own backend API with the page's session token. Validates shapes; stops on mismatch.
import { AdapterError } from './claude.js';
export { AdapterError };

export const site = { kind: 'chatgpt', origin: 'https://chatgpt.com' };
const need = (c, m) => { if (!c) throw new AdapterError(m); };
const iso = (t) => (t == null ? null : typeof t === 'number' ? new Date(t * 1000).toISOString() : String(t));

export function parseList(json) {
  need(json && Array.isArray(json.items), 'conversation list has no items');
  return json.items.map((c) => { need(typeof c.id === 'string', 'list item has no id'); return { id: c.id, updatedAt: iso(c.update_time) }; });
}

const textOf = (content) => {
  if (!content) return '';
  if (Array.isArray(content.parts)) return content.parts.map((p) => (typeof p === 'string' ? p : p?.text || '')).filter(Boolean).join('\n');
  return typeof content.text === 'string' ? content.text : '';
};

/** conversation/{id} -> NormalizedConversation. Walks current_node back to the root, so only the active branch is saved. */
export function normalize(json, { account, label, origin = 'https://chatgpt.com' }) {
  need(json && typeof json.mapping === 'object' && json.mapping, 'conversation has no mapping');
  const id = json.conversation_id || json.id;
  need(typeof id === 'string', 'conversation has no id');
  const chain = [];
  let node = json.current_node, guard = 0;
  while (node && json.mapping[node] && guard++ < 100000) { chain.unshift(json.mapping[node]); node = json.mapping[node].parent; }
  need(chain.length > 0, 'current_node not found in mapping');
  const messages = [];
  for (const n of chain) {
    const m = n.message; if (!m) continue;
    const role = m.author?.role;
    if (role !== 'user' && role !== 'assistant') continue; // system and tool turns are not chat text
    if (m.metadata?.is_visually_hidden_from_conversation) continue;
    const text = textOf(m.content);
    if (!text.trim()) continue;
    messages.push({ remoteId: m.id || n.id, parentId: n.parent || null, branch: 'main', role, text, thinking: null, tools: null, createdAt: iso(m.create_time) });
  }
  return { source: { kind: 'chatgpt', account, label: label || null }, remoteId: id, title: json.title || '(untitled)', url: `${origin}/c/${id}`,
    createdAt: iso(json.create_time), updatedAt: iso(json.update_time), incomplete: false, messages };
}

let session; // { token, userId }
export async function discover(get) {
  const s = await (await fetch('/api/auth/session', { credentials: 'include' })).json();
  need(s?.accessToken, 'not logged in to ChatGPT (no session token)');
  session = { token: s.accessToken };
  const account = s.user?.id || 'default';
  const items = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await get(`/backend-api/conversations?offset=${offset}&limit=100&order=updated`, session);
    const l = parseList(page); items.push(...l);
    if (l.length < 100) break;
  }
  return { account, list: items, auth: session };
}

export async function fetchConv(get, account, id, label) { return normalize(await get(`/backend-api/conversation/${id}`, session), { account, label }); }
