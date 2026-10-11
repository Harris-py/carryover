import type { Database } from 'bun:sqlite';
import { findPlan } from './bundle.ts';

/** Strips markup, harness wrappers and code so a message reads as plain prose. */
export function cleanText(t: string): string {
  return t.replace(/<([a-z_-]+)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<\/?[a-z_-]+[^>]*>/gi, ' ')
    .replace(/\[Workflow harness[^\]]*\]/gi, ' ').replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_>`|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const cut = (s: string, max: number) => {
  if (s.length <= max) return s;
  const c = s.slice(0, max - 1); const sp = c.lastIndexOf(' ');
  return (sp > max * 0.6 ? c.slice(0, sp) : c).replace(/[\s,;:.-]+$/, '') + '…';
};
/** First meaningful line, before line breaks are flattened (a pasted prompt's first line is usually its subject). */
const headline = (t: string): string => {
  const stripped = t.replace(/<([a-z_-]+)[^>]*>[\s\S]*?<\/\1>/gi, '\n').replace(/```[\s\S]*?```/g, '\n').replace(/\[Workflow harness[^\]]*\]/gi, '\n');
  for (const line of stripped.split('\n')) { const c = line.replace(/<\/?[a-z_-]+[^>]*>/gi, ' ').replace(/[#*_>`|]+/g, ' ').replace(/\s+/g, ' ').trim(); if (c.length >= 8) return c; }
  return cleanText(t);
};
const firstSentence = (t: string, max: number) => {
  const c = headline(t); const m = c.match(/^(.{20,}?[.!?])(\s|$)/);
  return cut(m ? m[1]! : c, max);
};

const POOR_TITLE = /^(\(untitled\)|untitled|new chat|)$/i;

/** Heading, description and progress for one chat. Pure text rules, no AI. */
export function describe(sourceTitle: string | null, sourceKind: string, msgs: { role: string; text: string }[]) {
  const first = msgs.find((m) => m.role === 'user' && cleanText(m.text).length > 3);
  const lastA = [...msgs].reverse().find((m) => m.role === 'assistant' && cleanText(m.text).length > 3);
  const own = (sourceTitle ?? '').trim();
  const poor = POOR_TITLE.test(own) || sourceKind === 'claude-code' || sourceKind === 'codex' || own.startsWith('<');
  const title = !poor ? own : first ? firstSentence(first.text, 72) : own || '(empty chat)';
  const summary = first ? cut(cleanText(first.text), 200) : '';
  const latest = lastA ? firstSentence(lastA.text, 150) : '';
  const plan = findPlan(msgs);
  return { title, summary, latest, stepCur: plan?.current ?? null, stepTotal: plan ? plan.items.length : null, hasCode: msgs.some((m) => m.text.includes('```')) };
}

export function refreshSummary(db: Database, chatId: number) {
  const chat = db.query('SELECT c.title, s.kind FROM chats c JOIN sources s ON s.id=c.source_id WHERE c.id=?').get(chatId) as any;
  if (!chat) return;
  const firstU = db.query(`SELECT role, text FROM messages WHERE chat_id=? AND superseded_at IS NULL AND role='user' AND text NOT LIKE '<%' ORDER BY id LIMIT 3`).all(chatId) as any[];
  const tail = (db.query(`SELECT role, text FROM messages WHERE chat_id=? AND superseded_at IS NULL ORDER BY id DESC LIMIT 14`).all(chatId) as any[]).reverse();
  const code = db.query(`SELECT 1 FROM messages WHERE chat_id=? AND superseded_at IS NULL AND text LIKE '%\`\`\`%' LIMIT 1`).get(chatId);
  const d = describe(chat.title, chat.kind, [...firstU, ...tail]);
  db.query('UPDATE chats SET display_title=?, summary=?, latest=?, step_cur=?, step_total=?, has_code=? WHERE id=?')
    .run(d.title, d.summary, d.latest, d.stepCur, d.stepTotal, code ? 1 : 0, chatId);
}

export function refreshAllSummaries(db: Database) {
  const ids = db.query('SELECT id FROM chats').all() as { id: number }[];
  db.transaction(() => { for (const { id } of ids) refreshSummary(db, id); })();
  return ids.length;
}
