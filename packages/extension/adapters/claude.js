// Claude adapter. API first. Responses are validated by shape; on mismatch we throw and save nothing (never guess).
export class AdapterError extends Error {}

const need = (cond, msg) => { if (!cond) throw new AdapterError(msg); };

export function parseList(json) {
  need(Array.isArray(json), 'conversation list is not an array');
  return json.map((c) => { need(typeof c.uuid === 'string', 'list item has no uuid'); return { uuid: c.uuid, name: c.name || '', updatedAt: c.updated_at, createdAt: c.created_at }; });
}

const textOf = (m) => {
  if (Array.isArray(m.content) && m.content.length) {
    const t = m.content.filter((b) => b.type === 'text' && b.text).map((b) => b.text).join('\n');
    if (t) return t;
  }
  return typeof m.text === 'string' ? m.text : '';
};

/** Raw chat_conversations/{id}?tree=true response -> NormalizedConversation (see packages/core/src/types.ts). */
export function normalize(json, { org, label, origin = 'https://claude.ai' }) {
  need(json && typeof json.uuid === 'string' && Array.isArray(json.chat_messages), 'conversation has no uuid/chat_messages');
  const messages = json.chat_messages.map((m) => {
    need(typeof m.uuid === 'string' && (m.sender === 'human' || m.sender === 'assistant'), 'message has unexpected shape');
    const blocks = Array.isArray(m.content) ? m.content : [];
    return {
      remoteId: m.uuid, parentId: m.parent_message_uuid || null, branch: 'main', role: m.sender === 'human' ? 'user' : 'assistant',
      text: textOf(m), thinking: blocks.filter((b) => b.type === 'thinking').map((b) => b.thinking).join('\n') || null,
      tools: blocks.filter((b) => b.type === 'tool_use').map((b) => ({ name: b.name, input: b.input })) , createdAt: m.created_at,
    };
  });
  return {
    source: { kind: 'claude', account: org, label: label || null }, remoteId: json.uuid, title: json.name || '(untitled)',
    url: `${origin}/chat/${json.uuid}`, createdAt: json.created_at, updatedAt: json.updated_at, incomplete: false, messages,
  };
}

export const listUrl = (org) => `/api/organizations/${org}/chat_conversations`;
export const chatUrl = (org, id) => `/api/organizations/${org}/chat_conversations/${id}?tree=true&rendering_mode=messages&render_all_tools=true`;

export const site = { kind: 'claude', origin: 'https://claude.ai' };

/** Tries the lastActiveOrg cookie first, then every org that lists chat capability (the cookie can be stale -> 403). */
export async function discover(get) {
  const m = document.cookie.match(/(?:^|; )lastActiveOrg=([^;]+)/);
  const tried = [];
  if (m) tried.push(decodeURIComponent(m[1]));
  try {
    const orgs = await get('/api/organizations');
    if (Array.isArray(orgs)) for (const o of orgs) if (o?.uuid && !tried.includes(o.uuid) && (!o.capabilities || o.capabilities.includes('chat'))) tried.push(o.uuid);
  } catch (e) { if (!tried.length) throw e; }
  let last;
  for (const org of tried) {
    try { return { account: org, list: parseList(await get(listUrl(org))).map((c) => ({ id: c.uuid, updatedAt: c.updatedAt })) }; } catch (e) { last = e; }
  }
  throw last || new AdapterError('no organization found');
}

export async function fetchConv(get, account, id, label) { return normalize(await get(chatUrl(account, id)), { org: account, label }); }
