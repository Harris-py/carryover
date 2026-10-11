import type { Database } from 'bun:sqlite';
import { redact } from './redact.ts';
import { NormalizedConversation } from './types.ts';
import { refreshSummary } from './describe.ts';

const now = () => new Date().toISOString();

export function upsertConversation(db: Database, input: NormalizedConversation, opts: { redact?: boolean } = {}) {
  const c = NormalizedConversation.parse(input);
  const rd = opts.redact === false ? (s: string) => s : redact;
  let added = 0, superseded = 0;
  db.transaction(() => {
    db.query(`INSERT INTO sources(kind,account,label) VALUES(?,?,?) ON CONFLICT(kind,account) DO UPDATE SET label=COALESCE(excluded.label,label)`)
      .run(c.source.kind, c.source.account, c.source.label ?? null);
    const sid = (db.query('SELECT id FROM sources WHERE kind=? AND account=?').get(c.source.kind, c.source.account) as any).id;
    let pid: number | null = null;
    if (c.project) {
      db.query('INSERT OR IGNORE INTO projects(name) VALUES(?)').run(c.project);
      pid = (db.query('SELECT id FROM projects WHERE name=?').get(c.project) as any).id;
    }
    db.query(`INSERT INTO chats(source_id,remote_id,title,url,project_id,created_at,updated_at,captured_at,incomplete)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(source_id,remote_id) DO UPDATE SET title=excluded.title, url=COALESCE(excluded.url,url),
      project_id=COALESCE(excluded.project_id,project_id), updated_at=COALESCE(excluded.updated_at,updated_at),
      captured_at=excluded.captured_at, incomplete=excluded.incomplete`)
      .run(sid, c.remoteId, rd(c.title), c.url ?? null, pid, c.createdAt ?? null, c.updatedAt ?? null, now(), c.incomplete ? 1 : 0);
    const chatId = (db.query('SELECT id FROM chats WHERE source_id=? AND remote_id=?').get(sid, c.remoteId) as any).id;
    const find = db.query('SELECT id,text FROM messages WHERE chat_id=? AND remote_id=? AND superseded_at IS NULL');
    const ins = db.query(`INSERT INTO messages(chat_id,remote_id,parent_id,branch,role,text,thinking,tools_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)`);
    const ftsIns = db.query('INSERT INTO messages_fts(rowid,text) VALUES(?,?)');
    const ftsDel = db.query('DELETE FROM messages_fts WHERE rowid=?');
    for (const m of c.messages) {
      const text = rd(m.text);
      const old = find.get(chatId, m.remoteId) as { id: number; text: string } | null;
      if (old) {
        if (old.text === text) continue;
        db.query('UPDATE messages SET superseded_at=? WHERE id=?').run(now(), old.id);
        ftsDel.run(old.id);
        superseded++;
      }
      const r = ins.run(chatId, m.remoteId, m.parentId ?? null, m.branch, m.role, text, m.thinking ? rd(m.thinking) : null,
        m.tools ? rd(JSON.stringify(m.tools)) : null, m.createdAt ?? null);
      ftsIns.run(Number(r.lastInsertRowid), text);
      added++;
    }
    db.query('UPDATE sources SET last_ok_at=?, last_sweep_at=?, last_error=NULL WHERE id=?').run(now(), now(), sid);
  })();
  const chat = db.query(`SELECT c.id FROM chats c JOIN sources s ON s.id=c.source_id WHERE s.kind=? AND s.account=? AND c.remote_id=?`)
    .get(c.source.kind, c.source.account, c.remoteId) as { id: number };
  if (added || superseded) refreshSummary(db, chat.id);
  return { chatId: chat.id, added, superseded };
}

export interface Hit { chatId: number; messageId: number; title: string; source: string; account: string; role: string; snippet: string; url: string | null; updatedAt: string | null }

/** Converts free text into a safe FTS5 query; operators AND/OR/NOT and "quoted" phrases pass through. */
export function toFtsQuery(q: string): string {
  const parts = q.match(/"[^"]*"|\S+/g) ?? [];
  return parts.map((p) => /^(AND|OR|NOT)$/.test(p) || /^".*"$/.test(p) ? p : `"${p.replace(/"/g, '')}"`).join(' ');
}

export function search(db: Database, q: string, o: { source?: string; account?: string; project?: string; since?: string; limit?: number } = {}): Hit[] {
  const where = ['m.superseded_at IS NULL', 'c.trashed_at IS NULL'];
  const args: any[] = [toFtsQuery(q)];
  if (o.source) { where.push('s.kind=?'); args.push(o.source); }
  if (o.account) { where.push('s.account=?'); args.push(o.account); }
  if (o.project) { where.push('p.name=?'); args.push(o.project); }
  if (o.since) { where.push('c.updated_at>=?'); args.push(o.since); }
  args.push(o.limit ?? 10);
  const sql = `SELECT c.id chatId, m.id messageId, COALESCE(c.display_title, c.title) title, s.kind source, s.account, m.role, c.url, c.updated_at updatedAt,
      m.text snippet
    FROM messages_fts JOIN messages m ON m.id=messages_fts.rowid JOIN chats c ON c.id=m.chat_id JOIN sources s ON s.id=c.source_id
    LEFT JOIN projects p ON p.id=c.project_id WHERE messages_fts MATCH ? AND ${where.join(' AND ')} ORDER BY rank LIMIT ?`;
  try {
    const terms = (q.match(/"[^"]+"|[^\s"]+/g) ?? []).filter((t) => !/^(AND|OR|NOT)$/.test(t)).map((t) => t.replace(/"/g, '').toLowerCase());
    return (db.query(sql).all(...args) as Hit[]).map((h) => ({ ...h, snippet: makeSnippet(h.snippet, terms) }));
  } catch { return []; }
}

function makeSnippet(text: string, terms: string[]): string {
  const low = text.toLowerCase();
  let at = -1;
  for (const t of terms) { const i = low.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const start = Math.max(0, at - 60);
  const body = text.slice(start, start + 200).replace(/\s+/g, ' ');
  return `${start > 0 ? '…' : ''}${body}${start + 200 < text.length ? '…' : ''}`;
}

export function recent(db: Database, o: { source?: string; project?: string; limit?: number } = {}) {
  const where = ['c.trashed_at IS NULL']; const args: any[] = [];
  if (o.source) { where.push('s.kind=?'); args.push(o.source); }
  if (o.project) { where.push('p.name=?'); args.push(o.project); }
  args.push(o.limit ?? 10);
  return db.query(`SELECT c.id, COALESCE(c.display_title, c.title) title, s.kind source, s.account, c.updated_at updatedAt, c.url,
      (SELECT count(*) FROM messages WHERE chat_id=c.id AND superseded_at IS NULL) messages
    FROM chats c JOIN sources s ON s.id=c.source_id LEFT JOIN projects p ON p.id=c.project_id
    WHERE ${where.join(' AND ')} ORDER BY COALESCE(c.updated_at,c.captured_at) DESC LIMIT ?`).all(...args);
}

export function getChat(db: Database, id: number) {
  const chat = db.query(`SELECT c.*, s.kind source, s.account, p.name project FROM chats c JOIN sources s ON s.id=c.source_id
    LEFT JOIN projects p ON p.id=c.project_id WHERE c.id=?`).get(id) as any;
  if (!chat) return null;
  const messages = db.query('SELECT * FROM messages WHERE chat_id=? AND superseded_at IS NULL ORDER BY id').all(id) as any[];
  return { chat, messages };
}

export function ensureProject(db: Database, name: string): number {
  db.query('INSERT OR IGNORE INTO projects(name) VALUES(?)').run(name);
  return (db.query('SELECT id FROM projects WHERE name=?').get(name) as any).id;
}

export function addFact(db: Database, project: string, statement: string, sourceMessageId?: number) {
  const pid = ensureProject(db, project);
  const r = db.query('INSERT INTO facts(project_id,statement,valid_from,source_message_id) VALUES(?,?,?,?)').run(pid, redact(statement), now(), sourceMessageId ?? null);
  db.query('INSERT INTO facts_fts(rowid,statement) VALUES(?,?)').run(Number(r.lastInsertRowid), statement);
  return Number(r.lastInsertRowid);
}

export function supersedeFact(db: Database, oldId: number, statement: string) {
  const old = db.query('SELECT project_id FROM facts WHERE id=? AND valid_to IS NULL').get(oldId) as any;
  if (!old) throw new Error(`no active fact ${oldId}`);
  db.query('UPDATE facts SET valid_to=? WHERE id=?').run(now(), oldId);
  db.query('DELETE FROM facts_fts WHERE rowid=?').run(oldId);
  const name = (db.query('SELECT name FROM projects WHERE id=?').get(old.project_id) as any).name;
  return addFact(db, name, statement);
}

export function addIdea(db: Database, title: string, body: string, project?: string) {
  const pid = project ? ensureProject(db, project) : null;
  const r = db.query('INSERT INTO ideas(project_id,title,body,created_at,updated_at) VALUES(?,?,?,?,?)').run(pid, redact(title), redact(body), now(), now());
  db.query('INSERT INTO ideas_fts(rowid,title,body) VALUES(?,?,?)').run(Number(r.lastInsertRowid), title, body);
  return Number(r.lastInsertRowid);
}

export function addPin(db: Database, o: { chatId?: number; messageId?: number; note?: string; project?: string }) {
  const pid = o.project ? ensureProject(db, o.project) : null;
  const r = db.query('INSERT INTO pins(project_id,chat_id,message_id,note,created_at) VALUES(?,?,?,?,?)').run(pid, o.chatId ?? null, o.messageId ?? null, o.note ? redact(o.note) : null, now());
  if (o.chatId) db.query('UPDATE chats SET pinned=1 WHERE id=?').run(o.chatId);
  return Number(r.lastInsertRowid);
}

export function wakeUp(db: Database, project: string) {
  const p = db.query('SELECT id, core_note FROM projects WHERE name=?').get(project) as any;
  if (!p) return null;
  return {
    coreNote: p.core_note as string,
    facts: db.query('SELECT id, statement FROM facts WHERE project_id=? AND valid_to IS NULL ORDER BY id DESC LIMIT 20').all(p.id),
    pins: db.query('SELECT id, chat_id chatId, message_id messageId, note FROM pins WHERE project_id=? ORDER BY sort, id DESC LIMIT 10').all(p.id),
    recentChats: recent(db, { project, limit: 3 }),
  };
}

export function audit(db: Database, client: string, tool: string, args: unknown) {
  db.query('INSERT INTO audit(at,client,tool,args_summary) VALUES(?,?,?,?)').run(now(), client, tool, JSON.stringify(args).slice(0, 300));
}

export function getSetting<T>(db: Database, key: string, dflt: T): T {
  const r = db.query('SELECT value FROM settings WHERE key=?').get(key) as any;
  return r ? JSON.parse(r.value) : dflt;
}
export function setSetting(db: Database, key: string, value: unknown) {
  db.query('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
}
