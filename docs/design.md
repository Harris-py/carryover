# Dashboard design notes

Goal: you glance at the Library and know which chat is the one. Quiet, paper-like, one accent colour, no gradients, no glow. The 3D is one calm page, not the whole app.

## Components borrowed (as patterns, rebuilt in plain HTML/CSS because the dashboard has no build step)
| Component | Seen in | What we take |
|---|---|---|
| Three-pane list + detail | Apple Notes, Bear, Mail | Library list in the middle, a preview pane on the right, so you confirm "that's the one" without opening it |
| Chat card: heading, two-line description, quiet meta row | Bear note list, Readwise Reader library | Title in strong weight, 2-line clamp description, small meta line (source, date, size) |
| View switch: cards / compact | Raindrop (grid, list, headlines) | A Cards / Compact toggle for scanning many chats |
| Date group headings (Today, Yesterday, This week) | Mail, Things | Sticky small-caps group labels |
| Command palette | shadcn `Command` in a `Dialog`, Linear, Raycast | ⌘K dialog with grouped results and arrow-key navigation |
| Secondary badge / outline chip | shadcn `Badge` | Quiet chips for Code, Step n of N, pinned |
| Segmented control | shadcn `Tabs` / `ToggleGroup` | Source filter and density toggle |
| Sidebar with counts | shadcn `Sidebar`, Notion | Navigation plus per-source filters with counts |
| Progress sliver | Things, Linear cycle bars | A thin bar on cards whose chat follows a numbered process |
| Reading column | Readwise Reader, Bear editor | 720 px column, generous line height |

Sources: Bear, Notion, Raindrop and Readwise Reader comparisons (fabric.so, contextbolt.com, readwise.io/changelog/better-library); shadcn composition guidance (command inside dialog, full card anatomy, secondary badges).

## Rules
- One accent (deep green). Source colours are small, desaturated dots only.
- No gradients, no glow, no blur, no emoji icons. Inline SVG line icons.
- Motion only for state changes (120 ms), and none under `prefers-reduced-motion`.
- The 3D Map renders on demand (no animation loop), has a normal list view as fallback, and loads only on its own page.
- Chat text is always inserted with textContent; markdown is rendered by a tiny safe renderer, never innerHTML.
