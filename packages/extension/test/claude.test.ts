import { expect, test } from 'bun:test';
import { NormalizedConversation } from '../../core/src/types.ts';
// @ts-ignore plain JS module
import { normalize, parseList, chatUrl } from '../adapters/claude.js';

// SYNTHETIC fixture shaped like the documented claude.ai response. Replace with a scrubbed real one after the Chrome spike.
const raw = { uuid: 'c1', name: 'Algebra', created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-01T10:05:00Z', chat_messages: [
  { uuid: 'm1', sender: 'human', text: 'hi', content: [{ type: 'text', text: 'solve x^2=4' }], created_at: '2026-10-01T10:00:00Z', parent_message_uuid: '0' },
  { uuid: 'm2', sender: 'assistant', text: '', content: [{ type: 'thinking', thinking: 'easy' }, { type: 'text', text: 'x = ±2' }], created_at: '2026-10-01T10:00:05Z', parent_message_uuid: 'm1' },
] };

test('normalize produces a valid NormalizedConversation', () => {
  const c = normalize(raw, { org: 'org1', label: 'uni' });
  const p = NormalizedConversation.parse(c);
  expect(p.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  expect(p.messages[1]!.thinking).toBe('easy');
  expect(p.url).toBe('https://claude.ai/chat/c1');
});
test('stops on unexpected shapes instead of guessing', () => {
  expect(() => normalize({ uuid: 'x' }, { org: 'o' })).toThrow();
  expect(() => normalize({ uuid: 'x', chat_messages: [{ uuid: 'm', sender: 'robot' }] }, { org: 'o' })).toThrow();
  expect(() => parseList({ error: 1 })).toThrow();
  expect(chatUrl('o', 'c')).toContain('tree=true');
});
