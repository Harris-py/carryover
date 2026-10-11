import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import type { Database } from 'bun:sqlite';
import { addFact, addIdea, addPin, audit, getChat, getSetting, makeBundle, openDb, recent, search, supersedeFact, wakeUp } from '@carryover/core';

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] });

export function buildServer(db: Database) {
  const server = new McpServer({ name: 'carryover', version: '0.1.0' });
  const client = () => server.server.getClientVersion()?.name ?? 'unknown';
  // Every tool goes through here: honours per-client pause and writes the audit log.
  const guard = <A>(tool: string, fn: (a: A) => unknown) => async (args: A) => {
    const c = client();
    if (getSetting<string[]>(db, 'paused_clients', []).includes(c)) return { ...text(`Carryover access is paused for client "${c}".`), isError: true };
    audit(db, c, tool, args);
    try { return text(fn(args) ?? 'not found'); } catch (e) { return { ...text(String(e)), isError: true }; }
  };
  const limit = z.number().int().min(1).max(30).optional();

  server.registerTool('chats_search', { description: 'Search saved AI chats (FTS5; supports AND, OR, NOT, "exact phrase"). Returns snippets with chat ids and links.',
    inputSchema: { query: z.string(), source: z.string().optional(), account: z.string().optional(), project: z.string().optional(), since: z.string().optional(), limit } },
    guard('chats_search', (a: any) => { const hits = search(db, a.query, { ...a, limit: a.limit ?? 8 }); return hits.length ? hits : 'no matches'; }));
  server.registerTool('chats_recent', { description: 'Latest saved chats.', inputSchema: { source: z.string().optional(), project: z.string().optional(), limit } },
    guard('chats_recent', (a: any) => recent(db, { ...a, limit: a.limit ?? 10 })));
  server.registerTool('chat_get', { description: 'Load one chat as Markdown. format: handoff (continue elsewhere: goal, steps, where you are)|brief|last_n|full|compact|user_only|code_only.',
    inputSchema: { id: z.number().int(), format: z.enum(['handoff', 'brief', 'last_n', 'full', 'compact', 'user_only', 'code_only']).optional(), n: z.number().int().optional() } },
    guard('chat_get', (a: any) => { const b = makeBundle(db, a.id, a.format ?? 'brief', { n: a.n }); return b && `${b.markdown}\n(~${b.tokens} tokens)`; }));
  server.registerTool('wake_up', { description: 'Very short project context: core note, active facts, pins, latest chats.', inputSchema: { project: z.string() } },
    guard('wake_up', (a: any) => wakeUp(db, a.project)));
  server.registerTool('context_for', { description: 'Best few snippets across all chats for a topic, with citations.', inputSchema: { topic: z.string(), limit } },
    guard('context_for', (a: any) => {
      const hits = search(db, a.topic.split(/\s+/).join(' OR '), { limit: a.limit ?? 5 });
      return hits.map((h) => `- [${h.source}/${h.account}] "${h.title}" (chat ${h.chatId}): ${h.snippet}`).join('\n') || 'no matches';
    }));
  server.registerTool('pins_list', { description: 'List pins.', inputSchema: { project: z.string().optional() } },
    guard('pins_list', (a: any) => db.query(`SELECT p.id, p.chat_id chatId, p.message_id messageId, p.note FROM pins p LEFT JOIN projects pr ON pr.id=p.project_id
      WHERE (?1 IS NULL OR pr.name=?1) ORDER BY p.id DESC LIMIT 50`).all(a.project ?? null)));
  server.registerTool('ideas_list', { description: 'List idea cards.', inputSchema: { project: z.string().optional() } },
    guard('ideas_list', (a: any) => db.query(`SELECT i.id, i.title, i.body FROM ideas i LEFT JOIN projects pr ON pr.id=i.project_id
      WHERE (?1 IS NULL OR pr.name=?1) ORDER BY i.id DESC LIMIT 50`).all(a.project ?? null)));
  server.registerTool('remember', { description: 'Add a fact to a project.', inputSchema: { project: z.string(), fact: z.string() } },
    guard('remember', (a: any) => ({ id: addFact(db, a.project, a.fact) })));
  server.registerTool('supersede', { description: 'Replace an active fact with a new one (the old one gets an end date).', inputSchema: { old_id: z.number().int(), new_fact: z.string() } },
    guard('supersede', (a: any) => ({ id: supersedeFact(db, a.old_id, a.new_fact) })));
  server.registerTool('pin', { description: 'Pin a chat (chat_id) or a note.', inputSchema: { chat_id: z.number().int().optional(), message_id: z.number().int().optional(), note: z.string().optional(), project: z.string().optional() } },
    guard('pin', (a: any) => { if (a.chat_id && !getChat(db, a.chat_id)) return null; return { id: addPin(db, { chatId: a.chat_id, messageId: a.message_id, note: a.note, project: a.project }) }; }));
  server.registerTool('idea_add', { description: 'Save an idea card.', inputSchema: { title: z.string(), body: z.string(), project: z.string().optional() } },
    guard('idea_add', (a: any) => ({ id: addIdea(db, a.title, a.body, a.project) })));
  return server;
}

if (import.meta.main) {
  await buildServer(openDb()).connect(new StdioServerTransport());
}
