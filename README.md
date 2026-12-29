# Carryover

One private place on your computer for all your AI chats.

[![Carryover front page](docs/images/cover.webp)](https://harris-py.github.io/projects/carryover.html)

![The chat library with made-up chats](docs/images/library.webp)

*The library, with made-up chats.*

## How it works

1. **Save.** It reads Claude Code and Codex sessions from your disk. A browser extension saves Claude and ChatGPT chats.
2. **Protect.** Passwords and keys it recognises are hidden before saving.
3. **Search.** Everything goes into one SQLite database with full-text search.
4. **Continue.** Turn a chat into a short hand-over and carry on in another account or app.

AI tools can also search the library through an MCP server. Saving uses no AI.

**Built with** TypeScript, Bun, SQLite, MCP and a Chrome extension.

## Run it

Needs [Bun](https://bun.sh).

```bash
git clone https://github.com/Harris-py/carryover.git
cd carryover
bun install
bun run carryover sweep              # save Claude Code and Codex chats
bun run carryover search "ohm's law"
bun run carryover daemon             # dashboard at http://127.0.0.1:7720
```

**Browser extension:** in Chrome, open `chrome://extensions`, turn on Developer mode and load `packages/extension`. The popup shows how to pair it.

**MCP server:** `bun run carryover setup claude-code` (or `codex`, `gemini`). To block one client, run `bun run carryover pause <client>`.

## Limits

- Early version. Saving from claude.ai has been used with real chats. ChatGPT saving has only been tested with sample data.
- The browser extension does not save Gemini chats yet.
- It hides only the secrets it recognises, so treat the database as private.

## More

[Design](docs/design.md) · [Site adapters](docs/adapters.md) · [Development log](docs/log.md) · [Credits](NOTICE)
