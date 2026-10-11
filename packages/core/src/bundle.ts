import type { Database } from 'bun:sqlite';
import { getChat } from './store.ts';

export type BundleFormat = 'brief' | 'last_n' | 'full' | 'compact' | 'user_only' | 'code_only' | 'selection' | 'handoff';
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

const CODE = /```[\s\S]*?```/g;

function compact(text: string, max = 1200): string {
  if (text.length <= max) return text;
  const code = text.match(CODE) ?? [];
  const prose = text.replace(CODE, '').trim();
  return `${prose.slice(0, max)}…\n${code.join('\n')}`.trim();
}

const NUM = /^\s*(?:[-*]\s*)?(?:\*\*)?(\d{1,2})[.)]\s+(.+)$/;

/** Finds the newest numbered list (3+ items) in assistant messages: the process the chat was following. */
export function findPlan(msgs: { role: string; text: string }[]): { items: { n: number; text: string }[]; current: number | null } | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]!.role !== 'assistant') continue;
    const items: { n: number; text: string }[] = [];
    let inFence = false;
    for (const line of msgs[i]!.text.split('\n')) {
      if (line.trim().startsWith('```')) { inFence = !inFence; continue; }
      const m = !inFence && line.match(NUM);
      if (m) items.push({ n: Number(m[1]), text: m[2]!.replace(/\*\*/g, '').trim().slice(0, 160) });
    }
    if (items.length >= 3 && items[0]!.n === 1) {
      const tail = msgs.slice(i).map((m) => m.text).join('\n');
      const mentions = [...tail.matchAll(/\b(?:step|stage|part)\s*#?(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\s+step\b/gi)].map((x) => Number(x[1] ?? x[2])).filter((n) => items.some((it) => it.n === n));
      return { items, current: mentions.length ? mentions[mentions.length - 1]! : null };
    }
  }
  return null;
}

function handoff(chat: any, msgs: any[], facts: string[], step?: number, budgetTokens = 3000): string {
  const goal = (msgs.find((m) => m.role === 'user' && !m.text.startsWith('<'))?.text ?? chat.title).replace(/\s+/g, ' ').slice(0, 600);
  const plan = findPlan(msgs);
  if (plan && step !== undefined) plan.current = plan.items.some((it) => it.n === step) ? step : plan.current;
  const out: string[] = [`# Continuing a conversation from another AI account`, '',
    `I was working with ${chat.source} (${chat.account}) and hit a limit. Please pick up exactly where we left off, without redoing finished work and without re-explaining the basics.`, '', `## Goal`, goal, ''];
  if (facts.length) out.push('## Known facts / decisions', ...facts.map((f) => `- ${f}`), '');
  if (plan) {
    out.push('## The process we are following');
    for (const it of plan.items) out.push(`${it.n}. ${it.text}${plan.current === it.n ? '  ← WE ARE HERE' : plan.current !== null && it.n < plan.current ? '  (done)' : ''}`);
    out.push('');
    if (plan.current !== null) {
      const rest = plan.items.filter((it) => it.n > plan.current!).map((it) => it.n);
      out.push(`I am on step ${plan.current}. ${rest.length ? `Remaining after it: step${rest.length > 1 ? 's' : ''} ${rest.join(', ')}.` : 'It is the last step.'}`, '');
    } else out.push('(I could not tell which step we are on; check the last messages below.)', '');
  }
  let used = estimateTokens(out.join('\n')); const tail: string[] = [];
  for (let i = msgs.length - 1, turns = 0; i >= 0 && turns < 4; i--) {
    const block = `**${msgs[i].role}:** ${compact(msgs[i].text, msgs[i].role === 'user' ? 1500 : 1200)}`;
    if (used + estimateTokens(block) > budgetTokens && tail.length) break;
    tail.unshift(block); used += estimateTokens(block);
    if (msgs[i].role === 'user') turns++;
  }
  out.push('## Where we left off (most recent messages)', '', tail.join('\n\n'), '',
    plan?.current != null ? `Continue with step ${plan.current}, then the remaining steps. Ask me only if something is truly ambiguous.` : 'Continue from the last message. Ask me only if something is truly ambiguous.');
  return out.join('\n');
}

export function makeBundle(db: Database, chatId: number, format: BundleFormat = 'brief', o: { n?: number; messageIds?: number[]; step?: number } = {}) {
  const got = getChat(db, chatId);
  if (!got) return null;
  const { chat, messages } = got;
  let msgs = messages.filter((m) => m.role === 'user' || m.role === 'assistant');
  let render = (m: any) => `**${m.role}:** ${m.text}`;
  switch (format) {
    case 'handoff': break;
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
  let body = `${preface}${msgs.map(render).join('\n\n')}`;
  if (format === 'handoff') {
    const facts = chat.project_id ? (db.query('SELECT statement FROM facts WHERE project_id=? AND valid_to IS NULL').all(chat.project_id) as any[]).map((f) => f.statement) : [];
    body = handoff(chat, msgs, facts, o.step);
  }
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
