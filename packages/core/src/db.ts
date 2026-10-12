import { Database } from 'bun:sqlite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { refreshAllSummaries } from './describe.ts';

export const HOME = process.env.CARRYOVER_HOME ?? join(homedir(), '.carryover');
export const DB_PATH = process.env.CARRYOVER_DB ?? join(HOME, 'carryover.db');

const MIGRATIONS: string[] = [
  `
CREATE TABLE sources(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, account TEXT NOT NULL, label TEXT,
  last_sweep_at TEXT, last_ok_at TEXT, last_error TEXT, cursor_json TEXT, UNIQUE(kind, account));
CREATE TABLE projects(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, core_note TEXT DEFAULT '');
CREATE TABLE chats(id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES sources(id), remote_id TEXT NOT NULL,
  title TEXT, url TEXT, project_id INTEGER REFERENCES projects(id), created_at TEXT, updated_at TEXT, captured_at TEXT,
  pinned INTEGER DEFAULT 0, starred INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, trashed_at TEXT,
  gone_upstream INTEGER DEFAULT 0, incomplete INTEGER DEFAULT 0, UNIQUE(source_id, remote_id));
CREATE TABLE messages(id INTEGER PRIMARY KEY, chat_id INTEGER NOT NULL REFERENCES chats(id), remote_id TEXT NOT NULL,
  parent_id TEXT, branch TEXT DEFAULT 'main', role TEXT NOT NULL, text TEXT NOT NULL, thinking TEXT, tools_json TEXT,
  created_at TEXT, superseded_at TEXT);
CREATE INDEX messages_chat ON messages(chat_id, id);
CREATE INDEX messages_remote ON messages(chat_id, remote_id);
CREATE TABLE attachments(id INTEGER PRIMARY KEY, message_id INTEGER REFERENCES messages(id), name TEXT, mime TEXT,
  path TEXT, bytes INTEGER, missing INTEGER DEFAULT 0);
CREATE TABLE labels(id INTEGER PRIMARY KEY, name TEXT UNIQUE, parent_id INTEGER, color TEXT);
CREATE TABLE chat_labels(chat_id INTEGER, label_id INTEGER, PRIMARY KEY(chat_id, label_id));
CREATE TABLE pins(id INTEGER PRIMARY KEY, project_id INTEGER, chat_id INTEGER, message_id INTEGER, note TEXT, color TEXT,
  sort INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE ideas(id INTEGER PRIMARY KEY, project_id INTEGER, title TEXT, body TEXT, tags TEXT, source_message_id INTEGER,
  created_at TEXT, updated_at TEXT);
CREATE TABLE facts(id INTEGER PRIMARY KEY, project_id INTEGER, statement TEXT NOT NULL, valid_from TEXT, valid_to TEXT,
  source_message_id INTEGER);
CREATE TABLE snippets(id INTEGER PRIMARY KEY, name TEXT UNIQUE, body TEXT, sort INTEGER DEFAULT 0);
CREATE TABLE links(a_kind TEXT, a_id INTEGER, b_kind TEXT, b_id INTEGER, relation TEXT);
CREATE TABLE imports(id INTEGER PRIMARY KEY, kind TEXT, file_hash TEXT, imported_at TEXT, added INTEGER, skipped INTEGER);
CREATE TABLE audit(at TEXT, client TEXT, tool TEXT, args_summary TEXT);
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE file_offsets(path TEXT PRIMARY KEY, offset INTEGER NOT NULL, meta_json TEXT);
CREATE VIRTUAL TABLE messages_fts USING fts5(text, content='', contentless_delete=1, tokenize='porter unicode61');
CREATE VIRTUAL TABLE ideas_fts USING fts5(title, body, content='', contentless_delete=1);
CREATE VIRTUAL TABLE facts_fts USING fts5(statement, content='', contentless_delete=1);
`,
  `
ALTER TABLE chats ADD COLUMN display_title TEXT;
ALTER TABLE chats ADD COLUMN summary TEXT;
ALTER TABLE chats ADD COLUMN latest TEXT;
ALTER TABLE chats ADD COLUMN step_cur INTEGER;
ALTER TABLE chats ADD COLUMN step_total INTEGER;
ALTER TABLE chats ADD COLUMN has_code INTEGER DEFAULT 0;
`,
];

export function openDb(path = DB_PATH): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  migrate(db, path);
  if (!db.query("SELECT 1 FROM settings WHERE key='summaries_v1'").get()) {
    refreshAllSummaries(db);
    db.query("INSERT INTO settings VALUES('summaries_v1','true')").run();
  }
  return db;
}

function migrate(db: Database, path: string) {
  const cur = (db.query('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (cur >= MIGRATIONS.length) return;
  if (cur > 0 && path !== ':memory:' && existsSync(path)) {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    copyFileSync(path, `${path}.bak-v${cur}-${Date.now()}`);
  }
  for (let v = cur; v < MIGRATIONS.length; v++) {
    db.transaction(() => { db.exec(MIGRATIONS[v]!); db.exec(`PRAGMA user_version=${v + 1}`); })();
  }
}
