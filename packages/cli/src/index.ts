#!/usr/bin/env bun
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { DB_PATH, findRoots, getSetting, makeBundle, openDb, recent, search, setSetting, sweepAll, writeMirror, type BundleFormat } from '@carryover/core';

const [cmd, ...rest] = process.argv.slice(2);
const mcpEntry = resolve(import.meta.dir, '../../mcp/src/index.ts');
const bun = process.execPath;

async function run(args: string[], o: { quiet?: boolean } = {}) {
  const p = Bun.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
  const out = await new Response(p.stdout).text() + await new Response(p.stderr).text();
  await p.exited; if (!o.quiet) console.log(out.trim()); return p.exitCode;
}

switch (cmd) {
  case 'daemon': { const { startDaemon } = await import('../../daemon/src/index.ts'); const d = startDaemon(); console.log(`carryoverd on http://127.0.0.1:${d.port}`); break; }
  case 'pair': {
    const db = openDb(); if (!rest[0]) { console.error('usage: carryover pair <extension-id>'); process.exit(1); }
    setSetting(db, 'extension_id', rest[0]);
    const { ensureToken } = await import('../../daemon/src/index.ts');
    console.log(`Paired. Paste this token into the extension popup:\n${ensureToken()}`); break;
  }
  case 'sweep': {
    const db = openDb(); const r = sweepAll(db);
    if (rest.includes('--mirror')) for (const c of db.query('SELECT id FROM chats').all() as any[]) writeMirror(db, c.id);
    console.log(JSON.stringify(r)); break;
  }
  case 'watch': {
    const db = openDb(); const every = Number(rest[0] ?? 500) * 1000;
    const tick = () => console.log(new Date().toISOString(), JSON.stringify(sweepAll(db)));
    tick(); setInterval(tick, every); break;
  }
  case 'search': {
    const db = openDb();
    for (const h of search(db, rest.join(' '), { limit: 10 })) console.log(`#${h.chatId} [${h.source}/${h.account}] ${h.title}\n   ${h.snippet.replace(/\s+/g, ' ')}`);
    break;
  }
  case 'recent': for (const c of recent(openDb(), { limit: 10 }) as any[]) console.log(`#${c.id} [${c.source}] ${c.title} (${c.messages} msgs)`); break;
  case 'send': {
    const [id, ...flags] = rest; const f = (flags[flags.indexOf('--format') + 1] ?? 'handoff') as BundleFormat;
    const b = makeBundle(openDb(), Number(id), f);
    if (!b) { console.error('no such chat'); process.exit(1); }
    if (flags.includes('--copy')) { const p = Bun.spawn(['pbcopy'], { stdin: 'pipe' }); p.stdin.write(b.markdown); p.stdin.end(); await p.exited; console.error(`copied (~${b.tokens} tokens)`); }
    else console.log(b.markdown);
    break;
  }
  case 'doctor': {
    const db = openDb();
    console.log(`DB: ${DB_PATH} (${existsSync(DB_PATH) ? (statSync(DB_PATH).size / 1e6).toFixed(1) + ' MB' : 'new'})`);
    for (const k of ['claude-code', 'codex'] as const) console.log(`${k} roots:`, findRoots(k).map((r) => r.dir).join(', ') || 'none found');
    for (const s of db.query(`SELECT s.kind, s.account, s.last_ok_at, s.last_error, (SELECT count(*) FROM chats WHERE source_id=s.id) chats FROM sources s`).all() as any[])
      console.log(`  ${s.kind}/${s.account}: ${s.chats} chats, last ok ${s.last_ok_at ?? 'never'}${s.last_error ? ', ERROR ' + s.last_error : ''}`);
    const paused = getSetting<string[]>(db, 'paused_clients', []); if (paused.length) console.log('paused MCP clients:', paused.join(', '));
    break;
  }
  case 'pause': case 'resume': {
    const db = openDb(); const cur = new Set(getSetting<string[]>(db, 'paused_clients', []));
    cmd === 'pause' ? cur.add(rest[0]!) : cur.delete(rest[0]!); setSetting(db, 'paused_clients', [...cur]); console.log([...cur]); break;
  }
  case 'setup': {
    const target = rest[0] ?? 'all';
    if (target === 'claude-code' || target === 'all') {
      await run(['claude', 'mcp', 'remove', 'carryover', '-s', 'user'], { quiet: true });
      await run(['claude', 'mcp', 'add', '-s', 'user', 'carryover', '--', bun, mcpEntry]);
    }
    if (target === 'codex' || target === 'all') await run(['codex', 'mcp', 'add', 'carryover', '--', bun, mcpEntry]);
    if (target === 'gemini' || target === 'all') await run(['gemini', 'mcp', 'add', 'carryover', bun, mcpEntry]);
    console.log('\nClaude Desktop: add to ~/Library/Application Support/Claude/claude_desktop_config.json:');
    console.log(JSON.stringify({ mcpServers: { carryover: { command: bun, args: [mcpEntry] } } }, null, 2));
    break;
  }
  default: console.log('carryover: daemon | pair <ext-id> | sweep [--mirror] | watch [secs] | search <q> | recent | send <id> [--format f] [--copy] | doctor | pause|resume <client> | setup [claude-code|codex|gemini]');
}
