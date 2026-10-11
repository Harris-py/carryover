import type { Database } from 'bun:sqlite';
import { getChat } from './store.ts';

export type BundleFormat = 'brief' | 'last_n' | 'full' | 'compact' | 'user_only' | 'code_only' | 'selection';
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

const CODE = /```[\s\S]*?```/g;

function compact(text: string, max = 1200): string {
  if (text.length <= max) return text;
  const code = text.match(CODE) ?? [];
  const prose = text.replace(CODE, '').trim();
  return `${prose.slice(0, max)}…\n${code.join('\n')}`.trim();
}

export function makeBundle(db: Database, chatId: number, format: BundleFormat = 'brief', o: { n?: number; messageIds?: number[] } = {}) {
  const got = getChat(db, chatId);
  if (!got) return null;
  const { chat, messages } = got;
  let msgs = messages.filter((m) => m.role === 'user' || m.role === 'assistant');
  let render = (m: any) => `**${m.role}:** ${m.text}`;
  switch (format) {
    case 'brief': msgs = lastTurns(msgs, o.n ?? 3); break;
    case 'last_n': msgs = lastTurns(msgs, o.n ?? 5); break;
    case 'compact': render = (m) => `**${m.role}:** ${compact(m.text)}`; break;
    case 'user_only': msgs = msgs.filter((m) => m.role === 'user'); break;
    case 'code_only':
      msgs = msgs.filter((m) => CODE.test(m.text) || (CODE.lastIndex = 0, false));
      render = (m) => (m.text.match(CODE) ?? []).join('\n'); break;
    case 'selection': msgs = msgs.filter((m) => (o.messageIds ?? []).includes(m.id)); break;
  }
  let preface = '';
  if (format === 'brief' && chat.project_id) {
    const facts = db.query('SELECT statement FROM facts WHERE project_id=? AND valid_to IS NULL').all(chat.project_id) as any[];
    const pins = db.query('SELECT note FROM pins WHERE project_id=? AND note IS NOT NULL').all(chat.project_id) as any[];
    if (facts.length || pins.length) preface = `## Project notes\n${[...facts.map((f) => f.statement), ...pins.map((p) => p.note)].map((s) => `- ${s}`).join('\n')}\n\n`;
  }
  const body = `${preface}${msgs.map(render).join('\n\n')}`;
  const fm = ['---', `source: ${chat.source}`, `account: ${chat.account}`, `title: ${JSON.stringify(chat.title)}`,
    `url: ${chat.url ?? ''}`, `updated: ${chat.updated_at ?? ''}`, `format: ${format}`, `messages: ${msgs.length}`,
    `tokens_estimate: ${estimateTokens(body)}`, '---'].join('\n');
  const markdown = `${fm}\n\n# ${chat.title}\n\n${body}\n`;
  return { markdown, tokens: estimateTokens(markdown), messages: msgs.length };
}

function lastTurns<T extends { role: string }>(msgs: T[], n: number): T[] {
  let turns = 0, i = msgs.length;
  while (i > 0 && turns < n) { i--; if (msgs[i]!.role === 'user') turns++; }
  return msgs.slice(i);
}
