import { expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { openDb, upsertConversation } from '@carryover/core';
import { buildServer } from './src/index.ts';

test('mcp tools over in-memory transport', async () => {
  const db = openDb(':memory:');
  upsertConversation(db, { source: { kind: 'claude', account: 'a' }, remoteId: 'x', title: 'Algebra', incomplete: false,
    messages: [{ remoteId: '1', role: 'user', text: 'quadratic formula help', branch: 'main' }] });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(db).connect(a);
  const c = new Client({ name: 't', version: '1' }); await c.connect(b);
  const tools = (await c.listTools()).tools.map((t) => t.name);
  expect(tools).toContain('chats_search');
  const r: any = await c.callTool({ name: 'chats_search', arguments: { query: 'quadratic' } });
  expect(r.content[0].text).toContain('Algebra');
  expect((db.query('SELECT count(*) n FROM audit').get() as any).n).toBe(1);
  db.query("INSERT INTO settings VALUES('paused_clients','[\"t\"]')").run();
  const p: any = await c.callTool({ name: 'chats_recent', arguments: {} });
  expect(p.isError).toBe(true);
});
