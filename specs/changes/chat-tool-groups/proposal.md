## Why

A coding reply often makes many tool calls in a row. Today `@shadowsongs-hub/chat` draws each call as its own
line or expandable row. A long run pushes the answer text far down, and a mobile thread fills with tool rows.
The approved iOS chat polish board (conductor-ios `docs/design/ios-chat-polish-preview.html` @ `d2fd339`) folds a run
of tool calls into one collapsed card with a count-first header. Conductor Web (HARN-5178) consumes this package,
and the iOS app (HARN-5173) builds the same card natively, so the web package needs the same behaviour.

Antigravity (agy) and Codex tool calls also read badly today. Their input keys (`CommandLine`, `AbsolutePath`,
`TargetFile`, `StartLine`) are not preview keys, so their rows show raw JSON in the summary.

## What Changes

- New opt-in `Thread` prop `groupTools` (off by default). With it on, each run of adjacent ordinary tool-call parts
  in an assistant message draws as one collapsible tool group card. Tools in `toolsByName` (and so `toolsInCard`)
  stay outside the group and end the run.
- The group is collapsed by default, while running and when finished. The user's open or closed choice stays while
  the turn streams. Opened, it shows the individual tool rows (expandable rows with `expandableTools` on).
- Count-first header. Running: a pulsing dot and `5 steps · 4 done, 1 running`. Finished: a check and
  `4 steps · 3 reads, 1 search`. It never lists raw tool names. Repeated reads or edits of one known path count once.
  Claude, Antigravity and Codex tool names map to verb classes (read, edit, search, command, fetch, other).
- `toolDetail` (`lib/tool-detail.ts`) previews `CommandLine`, `Path`, `AbsolutePath` and `TargetFile`. A path
  preview shows the file's basename. `StartLine`/`EndLine` give a line range, drawn as an `L1–172` chip on the row.
- Unit tests and one browser layout test in `packages/chat`, a README entry, and a playground toggle.

No breaking change. The one visible change with `groupTools` off is in `expandableTools` rows: a path preview now
shows the basename instead of the full path. The full path stays in the Args panel.

## Impact

- Code: `packages/chat/src/components/Thread.tsx`, `ToolRow.tsx`, new `ToolGroup.tsx`;
  `packages/chat/src/lib/tool-detail.ts`, new `lib/tool-groups.ts`; their tests.
- Docs and demo: `packages/chat/README.md`, `playground/src/App.tsx`, `playground/src/scripted-chat.ts`.
- Release: a `feat(chat)` commit opens a chat and chat-contract minor release through release-please.
  HARN-5178 (Conductor Web) waits for that release.
- No dependency change. It uses `MessagePrimitive.GroupedParts` from the installed `@assistant-ui/react` 0.15.31.
