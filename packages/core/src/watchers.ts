import type { Database } from 'bun:sqlite';
import { existsSync, openSync, readSync, closeSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { upsertConversation } from './store.ts';
import type { NormalizedMessage } from './types.ts';

type Kind = 'claude-code' | 'codex';

/** Finds the .claude (and .claude-*) projects dirs and the .codex sessions dirs; account = the dot-folder name. */
export function findRoots(kind: Kind, home = homedir()): { account: string; dir: string }[] {
  const prefix = kind === 'claude-code' ? '.claude' : '.codex';
  const sub = kind === 'claude-code' ? 'projects' : 'sessions';
  return readdirSync(home).filter((d) => d === prefix || d.startsWith(`${prefix}-`) || d.startsWith(`${prefix}_`))
    .map((d) => ({ account: d, dir: join(home, d, sub) })).filter((r) => existsSync(r.dir));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

/** Reads complete lines appended since `offset`. A trailing partial line is left for the next sweep. */
export function readNewLines(path: string, offset: number): { lines: string[]; offset: number } {
  const size = statSync(path).size;
  if (size < offset) offset = 0; // file was rewritten
  if (size === offset) return { lines: [], offset };
  const buf = Buffer.alloc(size - offset);
  const fd = openSync(path, 'r');
  try { readSync(fd, buf, 0, buf.length, offset); } finally { closeSync(fd); }
  const lastNl = buf.lastIndexOf(10);
  if (lastNl < 0) return { lines: [], offset };
  return { lines: buf.subarray(0, lastNl).toString('utf8').split('\n').filter(Boolean), offset: offset + lastNl + 1 };
}

const flat = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: any) => b?.text ?? '').filter(Boolean).join('\n') : '';

export function parseClaudeCodeLine(line: string): (NormalizedMessage & { sessionId: string; cwd?: string }) | null {
  let d: any; try { d = JSON.parse(line); } catch { return null; }
  if ((d.type !== 'user' && d.type !== 'assistant') || d.isMeta || !d.message || !d.sessionId) return null;
  const blocks = Array.isArray(d.message.content) ? d.message.content : [];
  const text = typeof d.message.content === 'string' ? d.message.content : flat(blocks.filter((b: any) => b.type === 'text'));
  const thinking = blocks.filter((b: any) => b.type === 'thinking').map((b: any) => b.thinking).join('\n') || null;
  const tools = blocks.filter((b: any) => b.type === 'tool_use').map((b: any) => ({ name: b.name, input: b.input }));
  if (!text.trim() && !tools.length) return null; // pure tool_result turns carry no chat text
  if (text.startsWith('<local-command') || text.startsWith('<command-name>')) return null;
  return { remoteId: d.uuid, parentId: d.parentUuid, role: d.type, text, thinking, tools: tools.length ? tools : null,
    createdAt: d.timestamp, branch: 'main', sessionId: d.sessionId, cwd: d.cwd };
}

export function parseCodexLine(line: string, meta: { id?: string; cwd?: string }) {
  let d: any; try { d = JSON.parse(line); } catch { return null; }
  if (d.type === 'session_meta') return { meta: { id: d.payload.id ?? d.payload.session_id, cwd: d.payload.cwd } };
  if (d.type !== 'response_item' || d.payload?.type !== 'message') return null;
  const role = d.payload.role;
  if (role !== 'user' && role !== 'assistant') return null;
  const text = flat(d.payload.content);
  if (!text.trim() || text.startsWith('<environment_context>')) return null;
  return { msg: { remoteId: `${meta.id}:${d.ordinal ?? d.timestamp}`, role, text, createdAt: d.timestamp, branch: 'main' } as NormalizedMessage };
}

export function sweepClaudeCode(db: Database, home = homedir()) {
  let files = 0, added = 0;
  for (const { account, dir } of findRoots('claude-code', home)) {
    for (const path of walk(dir)) {
      const prev = db.query('SELECT offset FROM file_offsets WHERE path=?').get(path) as { offset: number } | null;
      const { lines, offset } = readNewLines(path, prev?.offset ?? 0);
      if (!lines.length) continue;
      const bySession = new Map<string, { cwd?: string; msgs: NormalizedMessage[] }>();
      for (const l of lines) {
        const m = parseClaudeCodeLine(l); if (!m) continue;
        const { sessionId, cwd, ...msg } = m;
        const s = bySession.get(sessionId) ?? { cwd, msgs: [] }; s.msgs.push(msg); bySession.set(sessionId, s);
      }
      for (const [sid, s] of bySession) {
        const first = s.msgs.find((m) => m.role === 'user' && !m.text.startsWith('<'));
        const existing = db.query(`SELECT c.title FROM chats c JOIN sources so ON so.id=c.source_id WHERE so.kind='claude-code' AND so.account=? AND c.remote_id=?`).get(account, sid) as any;
        const r = upsertConversation(db, {
          source: { kind: 'claude-code', account }, remoteId: sid,
          title: existing?.title ?? (first?.text.replace(/\s+/g, ' ').slice(0, 80) || basename(s.cwd ?? sid)),
          project: undefined, incomplete: false, messages: s.msgs, updatedAt: s.msgs.at(-1)?.createdAt, createdAt: s.msgs[0]?.createdAt,
        });
        added += r.added;
      }
      db.query('INSERT INTO file_offsets(path,offset) VALUES(?,?) ON CONFLICT(path) DO UPDATE SET offset=excluded.offset').run(path, offset);
      files++;
    }
  }
  return { files, added };
}

export function sweepCodex(db: Database, home = homedir()) {
  let files = 0, added = 0;
  for (const { account, dir } of findRoots('codex', home)) {
    for (const path of walk(dir)) {
      const prev = db.query('SELECT offset, meta_json FROM file_offsets WHERE path=?').get(path) as any;
      const { lines, offset } = readNewLines(path, prev?.offset ?? 0);
      if (!lines.length) continue;
      let meta: { id?: string; cwd?: string } = prev?.meta_json ? JSON.parse(prev.meta_json) : {};
      const msgs: NormalizedMessage[] = [];
      for (const l of lines) {
        const r: any = parseCodexLine(l, meta); if (!r) continue;
        if (r.meta) meta = r.meta; else msgs.push(r.msg);
      }
      if (msgs.length && meta.id) {
        const existing = db.query(`SELECT c.title FROM chats c JOIN sources so ON so.id=c.source_id WHERE so.kind='codex' AND so.account=? AND c.remote_id=?`).get(account, meta.id) as any;
        const first = msgs.find((m) => m.role === 'user' && !m.text.startsWith('<'));
        added += upsertConversation(db, { source: { kind: 'codex', account }, remoteId: meta.id,
          title: existing?.title ?? (first?.text.replace(/\s+/g, ' ').slice(0, 80) || basename(meta.cwd ?? meta.id)),
          incomplete: false, messages: msgs, updatedAt: msgs.at(-1)?.createdAt, createdAt: msgs[0]?.createdAt }).added;
      }
      db.query('INSERT INTO file_offsets(path,offset,meta_json) VALUES(?,?,?) ON CONFLICT(path) DO UPDATE SET offset=excluded.offset, meta_json=excluded.meta_json')
        .run(path, offset, JSON.stringify(meta));
      files++;
    }
  }
  return { files, added };
}

export function sweepAll(db: Database, home = homedir()) {
  return { claudeCode: sweepClaudeCode(db, home), codex: sweepCodex(db, home) };
}
