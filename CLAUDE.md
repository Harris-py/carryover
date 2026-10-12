# Carryover
Bun + TypeScript monorepo. `packages/core` (db, store, watchers, bundles, mirror), `packages/mcp` (stdio), `packages/cli`.
- Run tests: `bun test`. DB: `~/.carryover/carryover.db` (override with CARRYOVER_DB / CARRYOVER_HOME).
- Read-only toward AI sites; never log in or send for the user. Redact before saving. New deps need the user's OK.
- Copy code only from MIT/Apache projects and record them in NOTICE.
- Each step: tests green, commit, note in docs/log.md.
