import { expect, test } from 'bun:test';
import { NormalizedConversation } from '../../core/src/types.ts';
// @ts-ignore plain JS
import { normalize, parseList } from '../adapters/chatgpt.js';

// SYNTHETIC fixture shaped like the documented conversation response (mapping tree + current_node).
const raw = { conversation_id: 'g1', title: 'Physics', create_time: 1790000000, update_time: 1790000100, current_node: 'n3', mapping: {
  root: { id: 'root', parent: null, message: null },
  n1: { id: 'n1', parent: 'root', message: { id: 'm1', author: { role: 'system' }, content: { parts: [''] } } },
  n2: { id: 'n2', parent: 'n1', message: { id: 'm2', author: { role: 'user' }, content: { content_type: 'text', parts: ['explain vernier'] }, create_time: 1790000010 } },
  old: { id: 'old', parent: 'n2', message: { id: 'mo', author: { role: 'assistant' }, content: { parts: ['abandoned branch'] } } },
  n3: { id: 'n3', parent: 'n2', message: { id: 'm3', author: { role: 'assistant' }, content: { parts: ['A vernier scale…'] }, create_time: 1790000020 } },
} };
test('chatgpt: active branch only, valid shape', () => {
  const c = NormalizedConversation.parse(normalize(raw, { account: 'user-1' }));
  expect(c.messages.map((m) => m.text)).toEqual(['explain vernier', 'A vernier scale…']);
  expect(c.url).toBe('https://chatgpt.com/c/g1');
});
test('chatgpt: stops on bad shapes', () => {
  expect(() => normalize({}, { account: 'a' })).toThrow();
  expect(() => parseList({ nope: 1 })).toThrow();
});
