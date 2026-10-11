// carryoverd: local daemon. 127.0.0.1 only; /api needs the token; the page itself loads without one.
import type { Database } from 'bun:sqlite';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { HOME, NormalizedConversation, findPlan, addIdea, addPin, getChat, getSetting, makeBundle, openDb, recent, search, sweepAll, upsertConversation, writeMirror, type BundleFormat } from '@carryover/core';
import { mkdirSync } from 'node:fs';

const DASH = resolve(import.meta.dir, '../../../dashboard');
export const PORT = Number(process.env.CARRYOVER_PORT ?? 7720);

export function ensureToken(home = HOME): string {
  mkdirSync(home, { recursive: true });
  const f = join(home, 'token');
  if (!existsSync(f)) { writeFileSync(f, randomBytes(24).toString('hex')); chmodSync(f, 0o600); }
  return readFileSync(f, 'utf8').trim();
}

const json = (v: unknown, status = 200, extra: HeadersInit = {}) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', ...extra } });
const MIME: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', woff2: 'font/woff2' };

export function health(db: Database) {
  const n = (sql: string) => (db.query(sql).get() as any).n as number;
  return {
    chats: n('SELECT count(*) n FROM chats'), messages: n('SELECT count(*) n FROM messages WHERE superseded_at IS NULL'),
    today: n(`SELECT count(*) n FROM messages WHERE date(created_at)=date('now')`),
    sources: db.query(`SELECT s.id, s.kind, s.account, s.label, s.last_ok_at lastOk, s.last_error lastError,
      (SELECT count(*) FROM chats WHERE source_id=s.id) chats, (SELECT count(*) FROM chats WHERE source_id=s.id AND incomplete=1) incomplete FROM sources s`).all(),
  };
}

export function listChats(db: Database, q: URLSearchParams) {
  const where = ['c.trashed_at IS NULL']; const args: any[] = [];
  for (const [p, col] of [['source', 's.kind'], ['account', 's.account'], ['project', 'p.name']] as const) if (q.get(p)) { where.push(`${col}=?`); args.push(q.get(p)); }
  if (q.get('pinned')) where.push('c.pinned=1');
  if (q.get('archived') !== '1') where.push('c.archived=0');
  const order = { updated: 'COALESCE(c.updated_at,c.captured_at) DESC', oldest: 'COALESCE(c.updated_at,c.captured_at) ASC', title: 'c.title COLLATE NOCASE', size: 'messages DESC' }[q.get('sort') ?? 'updated'] ?? 'c.id DESC';
  args.push(Math.min(Number(q.get('limit') ?? 100), 500), Number(q.get('offset') ?? 0));
  return db.query(`SELECT c.id, COALESCE(c.display_title, c.title) title, c.title rawTitle, c.summary, c.latest, c.step_cur stepCur, c.step_total stepTotal, c.has_code hasCode, s.kind source, s.account, p.name project, c.updated_at updatedAt, c.pinned, c.starred, c.incomplete,
      (SELECT count(*) FROM messages WHERE chat_id=c.id AND superseded_at IS NULL) messages
    FROM chats c JOIN sources s ON s.id=c.source_id LEFT JOIN projects p ON p.id=c.project_id WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args);
}

export function startDaemon(db = openDb(), o: { port?: number; token?: string; sweepEverySec?: number; mirror?: boolean } = {}) {
  const token = o.token ?? ensureToken();
  const sweepTimer = o.sweepEverySec === 0 ? null : setInterval(() => { try { sweepAll(db); } catch (e) { console.error('sweep failed', e); } }, (o.sweepEverySec ?? 500) * 1000);
  const server = Bun.serve({
    hostname: '127.0.0.1', port: o.port ?? PORT,
    async fetch(req) {
      const url = new URL(req.url);
      const hostOk = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.get('host') ?? '');
      if (!hostOk) return new Response('bad host', { status: 403 });
      const origin = req.headers.get('origin');
      const extId = getSetting<string | null>(db, 'extension_id', null);
      const cors: Record<string, string> = origin && extId && origin === `chrome-extension://${extId}`
        ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' } : {};
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, token);
      if (origin && !cors['access-control-allow-origin'] && origin !== url.origin) return json({ error: 'origin not allowed' }, 403);
      if (req.headers.get('authorization') !== `Bearer ${token}`) return json({ error: 'unauthorized' }, 401, cors);
      try { return json(await route(db, req, url, o.mirror !== false), 200, cors); }
      catch (e: any) { return json({ error: String(e?.message ?? e) }, e?.status ?? 500, cors); }
    },
  });
  return { port: server.port as number, token, close: async () => { if (sweepTimer) clearInterval(sweepTimer); await server.stop(true); } };
}

function serveStatic(path: string, token: string) {
  const rel = path === '/' ? 'index.html' : path.slice(1);
  if (!/^(index\.html|app\.css|js\/[\w-]+\.js|vendor\/[\w.-]+\.js|fonts\/[\w.-]+\.woff2)$/.test(rel)) return new Response('not found', { status: 404 });
  const f = join(DASH, rel);
  if (!existsSync(f)) return new Response('not found', { status: 404 });
  let body: string | Uint8Array = rel.endsWith('.woff2') ? new Uint8Array(readFileSync(f)) : readFileSync(f, 'utf8');
  if (rel === 'index.html') body = (body as string).replace('__TOKEN__', token);
  return new Response(body as BodyInit, { headers: { 'content-type': MIME[rel.split('.').pop()!]!, 'cache-control': 'no-store' } });
}

const handoffs = new Map<string, { markdown: string; title: string; at: number }>();
let lastHandoff = '';

const bad = (m: string, status = 400) => Object.assign(new Error(m), { status });

async function route(db: Database, req: Request, url: URL, mirror: boolean) {
  const p = url.pathname, q = url.searchParams, m = req.method;
  if (p === '/api/health') return health(db);
  if (p === '/api/chats') return listChats(db, q);
  if (p === '/api/search') return search(db, q.get('q') ?? '', { source: q.get('source') ?? undefined, account: q.get('account') ?? undefined, project: q.get('project') ?? undefined, limit: Number(q.get('limit') ?? 20) });
  if (p === '/api/map') return db.query(`SELECT c.id, COALESCE(c.display_title,c.title) title, s.kind source, c.updated_at updatedAt,
      (SELECT count(*) FROM messages WHERE chat_id=c.id AND superseded_at IS NULL) messages FROM chats c JOIN sources s ON s.id=c.source_id
      WHERE c.trashed_at IS NULL ORDER BY c.id LIMIT 3000`).all();
  if (p === '/api/recent') return recent(db, { limit: Number(q.get('limit') ?? 10) });
  let r = p.match(/^\/api\/chat\/(\d+)$/);
  if (r) { const c = getChat(db, Number(r[1])); if (!c) throw bad('not found', 404); return c; }
  r = p.match(/^\/api\/chat\/(\d+)\/preview$/);
  if (r) {
    const id = Number(r[1]);
    const c = db.query(`SELECT c.id, COALESCE(c.display_title,c.title) title, c.summary, c.latest, c.url, c.updated_at updatedAt, c.pinned, s.kind source, s.account FROM chats c JOIN sources s ON s.id=c.source_id WHERE c.id=?`).get(id) as any;
    if (!c) throw bad('not found', 404);
    const msgs = db.query('SELECT id, role, text, created_at createdAt FROM messages WHERE chat_id=? AND superseded_at IS NULL ORDER BY id').all(id) as any[];
    const real = msgs.filter((m) => m.role === 'user' || m.role === 'assistant');
    return { ...c, messages: real.length, plan: findPlan(real), recent: real.slice(-3).map((m) => ({ role: m.role, text: m.text.slice(0, 420) })) };
  }
  r = p.match(/^\/api\/chat\/(\d+)\/bundle$/);
  if (r) { const b = makeBundle(db, Number(r[1]), (q.get('format') ?? 'brief') as BundleFormat, { n: Number(q.get('n') ?? 0) || undefined, step: Number(q.get('step') ?? 0) || undefined }); if (!b) throw bad('not found', 404); return b; }
  r = p.match(/^\/api\/chat\/(\d+)\/(pin|archive|star|trash)$/);
  if (r && m === 'POST') {
    const id = Number(r[1]);
    if (r[2] === 'pin') { db.query('UPDATE chats SET pinned=1-pinned WHERE id=?').run(id); }
    if (r[2] === 'archive') db.query('UPDATE chats SET archived=1-archived WHERE id=?').run(id);
    if (r[2] === 'star') db.query('UPDATE chats SET starred=1-starred WHERE id=?').run(id);
    if (r[2] === 'trash') db.query('UPDATE chats SET trashed_at=? WHERE id=?').run(new Date().toISOString(), id);
    return { ok: true };
  }
  if (p === '/api/ingest' && m === 'POST') {
    const parsed = NormalizedConversation.safeParse(await req.json());
    if (!parsed.success) throw bad(`invalid conversation: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    const res = upsertConversation(db, parsed.data); if (mirror) writeMirror(db, res.chatId); return res;
  }
  if (p === '/api/chat-by-remote') {
    const row = db.query(`SELECT c.id FROM chats c JOIN sources s ON s.id=c.source_id WHERE s.kind=? AND c.remote_id=?`).get(q.get('kind') ?? '', q.get('remote') ?? '') as any;
    if (!row) throw bad('not found', 404); return { id: row.id };
  }
  if (p === '/api/handoff' && m === 'POST') {
    const b: any = await req.json();
    const bundle = makeBundle(db, Number(b.chatId), (b.format ?? 'handoff') as BundleFormat, { step: Number(b.step) || undefined });
    if (!bundle) throw bad('no such chat', 404);
    const id = crypto.randomUUID().slice(0, 8);
    for (const [k, v] of handoffs) if (Date.now() - v.at > 3600_000) handoffs.delete(k);
    handoffs.set(id, { markdown: bundle.markdown, title: getChat(db, Number(b.chatId))!.chat.title, at: Date.now() }); lastHandoff = id;
    db.query('INSERT INTO links(a_kind,a_id,b_kind,b_id,relation) VALUES(?,?,?,?,?)').run('chat', Number(b.chatId), 'handoff', 0, 'continued_in');
    return { id, tokens: bundle.tokens };
  }
  r = p.match(/^\/api\/handoff\/([\w-]+)$/);
  if (r) { const h = handoffs.get(r[1] === 'latest' ? lastHandoff : r[1]!); if (!h) throw bad('no such handoff (they expire after an hour)', 404); return h; }
  if (p === '/api/sweep' && m === 'POST') return sweepAll(db);
  if (p === '/api/pins') return db.query(`SELECT p.id, p.note, p.color, p.chat_id chatId, c.title, pr.name project FROM pins p LEFT JOIN chats c ON c.id=p.chat_id LEFT JOIN projects pr ON pr.id=p.project_id ORDER BY p.sort, p.id DESC`).all();
  if (p === '/api/ideas') return db.query(`SELECT i.id, i.title, i.body, pr.name project FROM ideas i LEFT JOIN projects pr ON pr.id=i.project_id ORDER BY i.id DESC`).all();
  if (p === '/api/snippets') return db.query('SELECT id, name, body FROM snippets ORDER BY sort, name').all();
  if (p === '/api/projects') return db.query(`SELECT p.id, p.name, p.core_note coreNote, (SELECT count(*) FROM chats WHERE project_id=p.id) chats FROM projects p ORDER BY p.name`).all();
  if (p === '/api/write' && m === 'POST') {
    const b: any = await req.json();
    if (b.kind === 'pin') return { id: addPin(db, b) };
    if (b.kind === 'idea') return { id: addIdea(db, b.title, b.body, b.project) };
    if (b.kind === 'snippet') { const name = String(b.name ?? '').trim().replace(/\s+/g, '-').slice(0, 40); if (!name || !b.body) throw bad('name and body needed'); db.query('INSERT INTO snippets(name,body) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET body=excluded.body').run(name, String(b.body)); return { ok: true, name }; }
    if (b.kind === 'core_note') { db.query('INSERT INTO projects(name,core_note) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET core_note=excluded.core_note').run(b.project, b.note); return { ok: true }; }
    throw bad('unknown kind');
  }
  throw bad('not found', 404);
}

if (import.meta.main) {
  const d = startDaemon();
  console.log(`carryoverd on http://127.0.0.1:${d.port}`);
}
