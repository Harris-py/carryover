import { expect, test } from 'bun:test';
import { openDb, upsertConversation } from '@carryover/core';
import { startDaemon } from './src/index.ts';

test('daemon: token, host check, ingest, search, page', async () => {
  const db = openDb(':memory:');
  const d = startDaemon(db, { port: 0, token: 'tok', sweepEverySec: 0, mirror: false });
  const base = `http://127.0.0.1:${d.port}`; const auth = { authorization: 'Bearer tok' };
  expect((await fetch(base + '/api/health')).status).toBe(401);
  expect((await fetch(base + '/api/health', { headers: auth })).status).toBe(200);
  expect((await fetch(base + '/api/health', { headers: { ...auth, origin: 'https://evil.example' } })).status).toBe(403);
  const html = await (await fetch(base + '/')).text(); expect(html).toContain('content="tok"');
  expect((await fetch(base + '/js/../../secret')).status).toBe(404);
  const bad = await fetch(base + '/api/ingest', { method: 'POST', headers: auth, body: JSON.stringify({ nope: 1 }) }); expect(bad.status).toBe(400);
  const ok = await fetch(base + '/api/ingest', { method: 'POST', headers: auth, body: JSON.stringify({ source: { kind: 'claude', account: 'a' }, remoteId: 'x', title: 'Algebra', messages: [{ remoteId: '1', role: 'user', text: 'quadratic formula' }] }) });
  expect((await ok.json()).added).toBe(1);
  const hits = await (await fetch(base + '/api/search?q=quadratic', { headers: auth })).json(); expect(hits[0].title).toBe('Algebra');
  const pin = await fetch(base + '/api/chat/1/pin', { method: 'POST', headers: auth }); expect(pin.status).toBe(200);
  expect((await (await fetch(base + '/api/chats?pinned=1', { headers: auth })).json()).length).toBe(1);
  const plan = '1. a thing\n2. b thing\n3. c thing\n4. d thing';
  await fetch(base + '/api/ingest', { method: 'POST', headers: auth, body: JSON.stringify({ source: { kind: 'claude', account: 'a' }, remoteId: 'y', title: 'Proc', messages: [{ remoteId: '1', role: 'user', text: 'go' }, { remoteId: '2', role: 'assistant', text: plan }] }) });
  const found = await (await fetch(base + '/api/chat-by-remote?kind=claude&remote=y', { headers: auth })).json();
  const ho = await (await fetch(base + '/api/handoff', { method: 'POST', headers: auth, body: JSON.stringify({ chatId: found.id, step: 3 }) })).json();
  const got = await (await fetch(base + '/api/handoff/' + ho.id, { headers: auth })).json();
  expect(got.markdown).toContain('3. c thing  ← WE ARE HERE');
  expect((await fetch(base + '/api/handoff/latest', { headers: auth })).status).toBe(200);
  expect((await fetch(base + '/api/handoff/nope', { headers: auth })).status).toBe(404);
  await d.close();
});
