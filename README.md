# Carryover

A local home for all your AI chats: SQLite + FTS5 store, a Markdown mirror in `~/.carryover`, and an MCP server. Saving uses zero AI usage. See the full plan in the repo history (v2, 2026-10-11).

**Built so far (Phases 0–3):** core store, Claude Code + Codex watchers, MCP server, CLI. The browser extension, daemon and dashboard are next.

```bash
bun install
bun test
bun run carryover sweep --mirror   # capture ~/.claude*/projects and ~/.codex*/sessions
bun run carryover search "vernier caliper"
bun run carryover doctor
bun run carryover setup claude-code   # register the MCP server (also: codex, gemini)
```

MCP tools: chats_search, chats_recent, chat_get, wake_up, context_for, pins_list, ideas_list, remember, supersede, pin, idea_add. Every call is audited; `carryover pause <client>` blocks a client.
