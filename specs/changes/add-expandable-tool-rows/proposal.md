## Why

In a chat built on `@shadowsongs-hub/chat`, each tool call draws as one compact line: an icon, the tool name, a
path and a status icon. The operator cannot see what the agent ran or what it got back. The console backend now
captures a bounded, redacted input and result text for each call (HARN-3561, agentic-conductor). It hands
them to `Thread` as the tool-call part's `args.inputText` and `result`. The package needs a row that shows them.
HARN-3562 then turns the row on in every console chat. The operator approved the board on 2026-12-19.

## What Changes

- `Thread` gains an opt-in `expandableTools` prop. It is off by default. Off, every tool line is today's line.
- On, a default tool line (`ToolLine`) with detail draws as a bordered, expandable row:
  - Collapsed: a chevron, a status icon (check, X, or a pulsing dot while running), the tool name in bold mono,
    a one-line truncated preview, and a tabular duration (or `running…`).
  - Expanded: a `Command` (or `Args`) section with the full input and a Copy button. Below it, an `Output` (or
    `Error output`) section with the result text and a Copy output button. Both texts are monospace. The output
    scrolls inside a 220px height bound.
  - Failed: a destructive-tinted 1px border, an X icon, and the output in the destructive tone.
- A row without detail stays today's single compact line, with no chevron and no box.
- Detail comes from the props `ToolLine` already receives: `args.inputText` (a string), else `args.input` (an
  object), and `result` when it is a string other than the `"done"` placeholder.
- New `ThreadLabels` keys for the section titles, the Copy output button and the running text.
- The README lists `expandableTools` in the Optional features table and describes it.
- A `feat(chat)` commit, so release-please opens a release of `@shadowsongs-hub/chat` (with chat-contract, which
  shares its version).

No breaking change. No wire or contract change.

## Impact

- Code: `packages/chat/src/components/Thread.tsx` (prop, context, labels, `ToolLine` branch), a new
  `packages/chat/src/components/ToolRow.tsx` (the expandable row), and a new `packages/chat/src/lib/tool-detail.ts`
  (pure detail and duration helpers).
- Tests: a new `tool-detail.test.ts`, cases added to `Thread.test.tsx` and `Thread.layout.browser.test.tsx`.
- Docs: `packages/chat/README.md`.
- Playground: an `Expandable tools` toggle and a seeded reply with the board's rows, for the render check.
- Public API: additive. One optional `Thread` prop and six optional label keys.
- Consumers: HARN-3562 (agentic-conductor) bumps the package and turns the prop on. It waits on this release.
