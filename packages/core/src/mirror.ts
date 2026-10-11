import type { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getChat } from './store.ts';
import { HOME } from './db.ts';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'untitled';
const GENERATED = new Set(['source', 'account', 'title', 'url', 'created', 'updated', 'messages', 'carryover_id']);

/** Writes one Markdown file per chat; frontmatter keys the user added by hand survive regeneration. */
export function writeMirror(db: Database, chatId: number, root = join(HOME, 'chats')): string | null {
  const got = getChat(db, chatId);
  if (!got) return null;
  const { chat, messages } = got;
  const dir = join(root, chat.project ?? chat.source);
  mkdirSync(dir, { recursive: true });
  const date = (chat.created_at ?? chat.captured_at ?? '').slice(0, 10);
  const file = join(dir, `${date}-${slug(chat.title ?? '')}-${chat.id}.md`);
  const extra: string[] = [];
  if (existsSync(file)) {
    const m = readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---/);
    for (const line of m?.[1]?.split('\n') ?? []) { const k = line.split(':')[0]!.trim(); if (k && !GENERATED.has(k)) extra.push(line); }
  }
  const fm = ['---', `carryover_id: ${chat.id}`, `source: ${chat.source}`, `account: ${chat.account}`, `title: ${JSON.stringify(chat.title)}`,
    `url: ${chat.url ?? ''}`, `created: ${chat.created_at ?? ''}`, `updated: ${chat.updated_at ?? ''}`, `messages: ${messages.length}`, ...extra, '---'].join('\n');
  const body = messages.map((m) => `### ${m.role}${m.created_at ? ` · ${m.created_at}` : ''}\n\n${m.text}`).join('\n\n');
  writeFileSync(file, `${fm}\n\n# ${chat.title}\n\n${body}\n`);
  return file;
}
