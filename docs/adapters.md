# Adapters
Every source (a site adapter or a file watcher) produces a `NormalizedConversation` (see `packages/core/src/types.ts`) and hands it to `upsertConversation`.
Rules: validate site responses with zod and stop on mismatch (never guess); API first, DOM fallback, set `incomplete: true` if the two disagree or a list timed out; message `remoteId` must be stable so edits supersede old versions; one fixture per adapter under `test/fixtures/` with scrubbed data.
