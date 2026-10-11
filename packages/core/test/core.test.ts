import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, upsertConversation, search, makeBundle, sweepAll, wakeUp, addFact, supersedeFact, toFtsQuery, getChat } from '../src/index.ts';

const conv = (texts: string[], extra: any = {}) => ({
  source: { kind: 'claude', account: 'org1' }, remoteId: 'c1', title: 'Vernier caliper', incomplete: false,
  messages: texts.map((t, i) => ({ remoteId: `m${i}`, role: i % 2 ? 'assistant' : 'user', text: t, branch: 'main' })), ...extra,
}) as any;

test('upsert, search, supersede edits', () => {
  const db = openDb(':memory:');
  expect(upsertConversation(db, conv(['what is least count', 'LC = 0.01 cm'])).added).toBe(2);
  expect(upsertConversation(db, conv(['what is least count', 'LC = 0.01 cm'])).added).toBe(0);
  const r = upsertConversation(db, conv(['what is least count', 'LC = 0.02 mm']));
  expect(r.superseded).toBe(1);
  expect(search(db, 'least count').length).toBe(1);
  expect(search(db, '"0.01"').length).toBe(0);
  expect(search(db, 'LC NOT least').length).toBe(1);
  expect(search(db, 'least', { source: 'chatgpt' }).length).toBe(0);
});

test('redaction before saving', () => {
  const db = openDb(':memory:');
  upsertConversation(db, conv(['key sk-ant-abcdefgh12345678 here']));
  const { messages } = getChat(db, 1)!;
  expect(messages[0].text).not.toContain('abcdefgh');
});

test('bundles and facts', () => {
  const db = openDb(':memory:');
  upsertConversation(db, conv(['q1', 'a1', 'q2', 'a2', 'q3', 'a3', 'q4', '```js\nx\n```'], { project: 'Physics' }));
  addFact(db, 'Physics', 'exam on Friday');
  const old = addFact(db, 'Physics', 'old fact');
  supersedeFact(db, old, 'new fact');
  expect(wakeUp(db, 'Physics')!.facts.map((f: any) => f.statement)).toEqual(['new fact', 'exam on Friday']);
  const b = makeBundle(db, 1, 'brief')!;
  expect(b.markdown).toContain('exam on Friday');
  expect(b.markdown).not.toContain('q1');
  expect(makeBundle(db, 1, 'code_only')!.markdown).toContain('```js');
  expect(makeBundle(db, 1, 'user_only')!.messages).toBe(4);
});

test('fts query escaping', () => { expect(toFtsQuery('a-b OR "c d"')).toBe('"a-b" OR "c d"'); });

test('watchers read only new bytes', () => {
  const home = mkdtempSync(join(tmpdir(), 'co-'));
  const dir = join(home, '.claude-work', 'projects', 'p'); mkdirSync(dir, { recursive: true });
  const f = join(dir, 's.jsonl');
  const line = (u: string, t: string, type = 'user') => JSON.stringify({ type, uuid: u, sessionId: 'S1', timestamp: '2026-01-01T00:00:00Z', message: { role: type, content: t } }) + '\n';
  writeFileSync(f, line('1', 'hello vernier') + line('2', 'hi', 'assistant'));
  const cdir = join(home, '.codex', 'sessions', '2026'); mkdirSync(cdir, { recursive: true });
  writeFileSync(join(cdir, 'r.jsonl'), [
    { type: 'session_meta', payload: { id: 'X1', cwd: '/a' } },
    { type: 'response_item', ordinal: 1, timestamp: 't', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'codex question' }] } },
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  const db = openDb(':memory:');
  expect(sweepAll(db, home).claudeCode.added).toBe(2);
  expect(sweepAll(db, home).claudeCode.added).toBe(0);
  appendFileSync(f, line('3', 'more'));
  expect(sweepAll(db, home).claudeCode.added).toBe(1);
  expect(search(db, 'codex')[0]!.source).toBe('codex');
  expect(search(db, 'hello')[0]!.account).toBe('.claude-work');
});

test('handoff keeps the process and the current step', () => {
  const db = openDb(':memory:');
  const plan = 'Here is the plan:\n1. Set up the project\n2. Write the parser\n3. Add tests\n4. Wire the CLI\n5. Write the docs\n6. Release';
  upsertConversation(db, conv(['build me a tool', plan, 'ok done with 1-4, now step 5 please', 'Sure, for step 5 start with the README'], { title: 'Build a tool' }));
  const h = makeBundle(db, 1, 'handoff')!.markdown;
  expect(h).toContain('5. Write the docs  ← WE ARE HERE');
  expect(h).toContain('2. Write the parser  (done)');
  expect(h).toContain('Remaining after it: step 6');
  expect(h).toContain('build me a tool');
  expect(h).toContain('Continue with step 5');
});

import { describe as describeChat } from '../src/index.ts';
test('describe: clean heading and summary without AI', () => {
  const d = describeChat('', 'codex', [
    { role: 'user', text: '<environment_context>cwd</environment_context> Fix the login bug in auth.ts. It crashes on empty passwords and I do not know why.' },
    { role: 'assistant', text: 'The crash comes from a missing null check. Here is the fix:\n```ts\nx\n```' }]);
  expect(d.title).toBe('Fix the login bug in auth.ts.');
  expect(d.latest).toBe('The crash comes from a missing null check.');
  expect(d.hasCode).toBe(true);
  expect(describeChat('Algebra help', 'claude', [{ role: 'user', text: 'x' }]).title).toBe('Algebra help');
});
