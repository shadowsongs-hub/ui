## Context

Recon at `origin/main @ c202aec` (shadowsongs-hub/ui).

- `packages/chat/src/components/Thread.tsx` draws an assistant message with `MessagePrimitive.Parts`:
  - Default layout, `AssistantMessage` (`Thread.tsx:2172-2200`): `components={{ Text: AssistantText, tools, data: COMPACT_DATA_COMPONENTS }}`,
    where `tools` is `{ by_name: toolsByName, Fallback: ToolLine }`.
  - Labelled layout (`speakers`), `LabelledAssistantMessage` (`Thread.tsx:2045-2125`): one `Parts` pass inside the card
    (`by_name: cardTools`, where by-name tools draw `NoTool` unless in `toolsInCard`, `Fallback: ToolLine`) and one pass
    below the card (by-name tools only).
  - `ToolLine` (`Thread.tsx:387-400`) draws a muted one-line row, or `ToolRow` when `expandableTools` is on and
    `toolDetail` returns a detail. Running is `result === undefined`, failed is `isError === true`.
  - Opt-in render switches ride in `ThreadSlots` (`Thread.tsx:247-258`, `copyAndHighlight`, `expandableTools`), filled
    in the `slots` memo (`Thread.tsx:2995-3020`).
- `ToolRow.tsx` is an uncontrolled native `<details class="chat-tool chat-tool-row">` with a 5-column summary grid
  (chevron, status icon, name, truncated preview, meta). Its `StatusIcon` already draws the pulsing dot
  (`size-[7px] rounded-full bg-primary motion-safe:animate-pulse`) and the success check.
- `lib/tool-detail.ts` `PREVIEW_KEYS` is `command, file_path, path, notebook_path, pattern, url, query`. An agy input
  such as `{"AbsolutePath": "...", "StartLine": 1, "EndLine": 172}` has none, so the preview is the compact JSON.
- `@assistant-ui/react` 0.15.31 (lockfile) ships `MessagePrimitive.GroupedParts` (from `@assistant-ui/core` 0.3.31,
  `dist/react/primitives/message/MessageGroupedParts.d.ts`). It takes `groupBy(part) => ["group-…"] | []` and a render
  function. Adjacent parts with the same key coalesce into one group node. A group node's React key is
  `JSON.stringify([key, idKey ?? nodeKey])`, where `idKey` comes from the group's first part id. The key is stable while
  parts append, so the group element is not remounted during streaming. The group render receives
  `counts` (running, complete, …) and `indices`. A leaf render returning `null` falls back to the registered tool UI.
  `indicator` defaults to `"no-text"`, which emits an extra trailing render while running.
- The README is checked by `src/readme.test.ts`: every `Thread` prop must appear in a README code span.
- `AGENTS.md`: test through the public result; extend an existing test before adding one; `feat` commits release.

### Reference design

Approved board: the approved iOS board, path `docs/design/ios-chat-polish-preview.html`. The ticket names it as the
approved reference, and this board covers the tool group. The board has no PNGs; it was rendered with headless
Chromium at 1400px (catppuccin-frappe) and inspected. Relevant regions: `.tool-group` (lines 231-282 CSS, 555-645
markup).

## Goals / Non-Goals

**Goals:**
- `groupTools` opt-in: adjacent ordinary tool calls fold into one collapsed card, with a count-first header.
- Stable open or closed state through streaming.
- Verb classes for Claude, Antigravity and Codex names; one count per known path for reads and edits.
- agy/Codex previews: `CommandLine`, `Path`, `AbsolutePath`, `TargetFile`, basename, `L<start>–<end>` range chip.

**Non-Goals:**
- The iOS app and the web console adoption.
- Board regions outside the tool group: the composer dock, the queue tray, the model/effort sheet, the type scale,
  and the `Working · 5 tool calls` status line. They belong to the iOS app and the web console; this ticket names only
  the tool group, its header and the row preview.
- Localised count text (see D5).
- Any change to `toolsByName` or `toolsInCard` behaviour.

## Decisions

### D1 [planner-decided, H3] Prop shape: one boolean `groupTools`, beside `expandableTools`

`groupTools?: boolean`, default `false`, carried in `ThreadSlots` exactly like `expandableTools`
(per `Thread.tsx:247-258` and the `slots` memo). Off, the message renders through today's `MessagePrimitive.Parts`
path unchanged, so no existing test moves.

Rejected:
- An object prop (`groupTools={{ minRun, defaultOpen }}`). The ticket fixes collapsed-by-default and names no knob.
  A boolean is the smallest contract and matches every other opt-in in the package.
- Grouping implied by `expandableTools`. That changes today's rows for every current consumer.

### D2 [planner-decided, H3] Grouping sits in the message render, through `MessagePrimitive.GroupedParts`

With `groupTools` on, the parts pass that draws the fallback tools uses `MessagePrimitive.GroupedParts`:
- In `AssistantMessage`: the single `Parts` pass.
- In `LabelledAssistantMessage`: the inside-card pass only. The below-card pass stays `MessagePrimitive.Parts`, because
  it draws only by-name tools, which are never grouped.

`groupBy(part, context)`: `["group-tools"]` for a `tool-call` part whose `toolName` has no defined component in
`toolsByName` and no registered tool UI in `context.toolUIs[toolName]?.[0]`; `[]` for everything else. A by-name tool
(whether it draws in the card via `toolsInCard`, or below it) is ungrouped, so it breaks the run, and two runs on
either side of it are two groups. A tool with a registered tool UI (makeAssistantToolUI, useAssistantToolUI, toolkit or
an MCP app UI) is not an ordinary call either: it stays outside the group and ends the run like a by-name tool. Text
and compact data parts also break runs. `groupBy` is built in a `useMemo` on `toolsByName`, so the tree memo holds
across renders.

The render function dispatches on `part.type`, mirroring today's `components`:
- `"group-tools"` → `<ToolGroup indices={part.indices}>{children}</ToolGroup>`.
- `"text"` → `<AssistantText />` (the default layout) or the same `AssistantText` inside the card.
- `"tool-call"` → the registered tool UI `part.toolUI` first (null when there is none), then the by-name component
  for that pass (`toolsByName[name]` in the default layout, `cardTools[name]` in the card), else
  `<ToolLine {...part} />`. With `groupTools` off the registered tool UI keeps precedence as `Parts` resolves it.
- `"data"` → `CompactMarker` for `COMPACT_PART_NAME` in the default layout (as `COMPACT_DATA_COMPONENTS`), else `null`.
- anything else → `null`.
- `indicator="never"`, so no extra trailing render appears; `Thinking` and `StillWriting` keep drawing as today.

A single-call run is also a group (`1 step · 1 read`). This keeps one shape and keeps the reply short.

Rejected:
- `components.ToolGroup` on `MessagePrimitive.Parts`. It is deprecated in 0.15.31, and it groups every adjacent
  `tool-call`, including by-name tools, which the ticket keeps outside.
- Pre-splitting `message.content` ourselves and rendering `PartByIndex`. It rebuilds what `GroupedParts` ships, and
  loses its stable keys.
- A group only for runs of 2 or more. Two shapes for the same thing, and a lone running call would jump from a row to a
  card when the second call arrives, breaking the stable-state goal.

### D3 [planner-decided, H3] `ToolGroup` is an uncontrolled native `<details>`, collapsed by default

New `components/ToolGroup.tsx`: `<details class="chat-tool-group group/toolgroup" data-status="running|done|failed">`
with no `open` attribute, a `<summary>` header and the rows inside. This copies `ToolRow`'s pattern
(`ToolRow.tsx`, uncontrolled `details`). The browser keeps the user's open or closed state on the DOM element, and the
stable `GroupedParts` key (Context) keeps that element mounted while the turn streams, so the choice persists. Closed
rows stay mounted, so `ToolRow`'s duration clock keeps running while the group is closed.

Accessibility: modern-web-guidance `accordion` guide — "Build accordions from a set of adjacent `details` elements";
"Do not put headings inside `summary`". The summary holds only spans. No extra ARIA, no arrow-key handling.

Rejected:
- A `<button aria-expanded>` with React `useState`. More code for the same behaviour, and hiding rows by unmounting
  would reset row durations and row open state.

### D4 [planner-decided, H3] Count-first summary in a pure `lib/tool-groups.ts`

`summarizeToolGroup(calls)` takes `{ toolName, args, result, isError }[]` and returns
`{ steps, running, done, failed, verbs: { read, edit, search, command, fetch, other } }`. `formatToolGroupSummary`
turns it into the header text. `ToolGroup` reads the calls for its `indices` from `useAuiState((s) => s.message.content)`
(the same stable-array selector `CompactRows` uses, `Thread.tsx:1683-1686`).

- `steps` = number of calls in the group.
- Status per call is `ToolLine`'s rule: `result === undefined` running, `isError === true` failed, else done.
- Running header (any call running): `<steps> step(s) · <done> done, <running> running`; a non-zero failed count adds
  `, <failed> failed` before running; a zero done count is left out. Examples: `5 steps · 4 done, 1 running`,
  `1 step · 1 running`.
- Finished header: `<steps> step(s) · ` plus the non-zero verb counts in fixed order read, edit, search, command,
  fetch, other, joined by `, `, each pluralised: `3 reads, 1 search`; `2 edits`; `1 command`; `2 fetches`; `1 other`.
  Never a tool name. A finished group with any failed call draws the failed icon and `data-status="failed"`.
- Known path: the first non-empty string of `file_path`, `path`, `notebook_path`, `AbsolutePath`, `TargetFile`, `Path`
  in the parsed input (`args.inputText` JSON or `args.input`), else `args.path`. Reads and edits with a known path count
  once per distinct path within the group. Calls without a known path count once each. Other verbs count every call.
  So `4 steps · 3 reads, 1 search` can come from 4 calls, or from 5 calls where two read the same file.
- Verb classes (case-insensitive exact names unless noted):
  - read: `Read`, `NotebookRead`, `read_file`, `view_file`, `view_file_outline`, `view_code_item`
  - edit: `Edit`, `MultiEdit`, `Write`, `NotebookEdit`, `edit_file`, `write_file`, `write_to_file`,
    `replace_file_content`, `multi_replace_file_content`, `file_change`
  - search: `Grep`, `Glob`, `LS`, `WebSearch`, `grep_search`, `find_by_name`, `codebase_search`, `list_dir`,
    `search_web`, and any name matching `/^mcp_.*search$/i` (covers `mcp_*_batch_search`)
  - command: `Bash`, `BashOutput`, `run_command`, `command_execution`, `shell`, `exec_command`, `local_shell_call`
  - fetch: `WebFetch`, `read_url_content`
  - other: everything else.

The status icon reuses `ToolRow`'s `StatusIcon`, exported from `ToolRow.tsx` (pulsing dot running, check done, X failed).

Rejected:
- Order verbs by first appearance. Less predictable for tests and readers; the board's examples read the same either way.
- A distinct-path count in `steps`. The board's `4 steps` header shows steps as calls made, with the dedup applied to the
  verb counts, as the ticket says ("count repeated reads or edits of one known path once").

### D5 [planner-decided, H3] Header text is built in English, with no new `labels` keys

The count text is not added to `ThreadLabels`. A faithful set needs singular and plural templates for steps, done,
running, failed and six verbs (about 22 keys), or a function-valued label, which breaks the string-only
`ThreadLabels` contract and `withLabels` merge (`Thread.tsx:684-695`). Every consumer today is English (the web console).
The text lives in `formatToolGroupSummary`, so a later localisation change has one place to edit.

Rejected: template keys with `{n}` placeholders (no such pattern exists in the package today, and 22 keys for one
header); a `formatToolGroupSummary` prop (a new public function contract nobody asked for).

### D6 [planner-decided, H3] `toolDetail` previews and range

- `PREVIEW_KEYS` becomes `command, CommandLine, file_path, AbsolutePath, TargetFile, path, Path, notebook_path,
  pattern, url, query`. `CommandLine` folds whitespace like a command string.
- A path-valued key (`file_path`, `AbsolutePath`, `TargetFile`, `path`, `Path`, `notebook_path`, and the `args.path`
  fallback) previews as its basename: the text after the last `/` or `\`, with trailing separators dropped; an input
  with no separator stays as is. This is what the board's rows show (`ModelEffortSheet.swift`, not the full path)
  and what the ticket asks ("read rows show basename"). A path from the input stays in the Args panel; a separate
  `args.path` that the preview shortens shows as its own muted monospace line above the Args and Output sections
  (full path, no heading and no copy button) while the Args text stays exactly the tool's input. `ToolDetail` carries
  it as `path: string | null`.
- `ToolDetail` gains `range: string | null`. Integer `StartLine` and `EndLine` → `L<start>–<end>` (en dash);
  `StartLine` alone → `L<start>`; otherwise `null`. Read from the same parsed input object.
- `ToolRow`'s summary adds a range chip after the preview when `range` is not null: mono, `text-[10.5px]`, `bg-muted`,
  border, `rounded`, `px-[5px]`, `shrink-0`. The summary grid gets one more `auto` column.

Existing `tool-detail.test.ts` cases that expect a path preview (`src/a.py`) change to the basename (`a.py`). That is a
visible change to `expandableTools` rows; the README states it.

Rejected: basename only for agy keys (Claude `file_path` rows would keep long paths, and the board shows basenames);
a `StartLine` range for every tool (a range is only drawn when those keys exist, which is reads in practice).

### D7 Rows inside a group draw flat

Inside `.chat-tool-group`, rows lose their own card: the group's list adds
`[&_.chat-tool-row]:my-0 [&_.chat-tool-row]:rounded-md [&_.chat-tool-row]:border-0 [&_.chat-tool-row]:bg-transparent`
and `[&_p.chat-tool]:my-0 [&_p.chat-tool]:px-2`. The list has a top border and `px-1.5 py-1` padding, as the board's
`.tool-list`. A failed row keeps its destructive status icon.

## Visual Delta

Board: the approved iOS board, `docs/design/ios-chat-polish-preview.html`, regions `.tool-group`, `.tool-group-hdr`,
`.tool-list`, `.tool-row-btn`, `.tool-range`.

- (a) Surface elevation: the group card is `bg-card` with `border` and `rounded-lg` (board `--card`, `--border`,
  `--r-lg` 8px) on the message background. Rows inside are transparent on the card (no nested card). Do not flatten
  the group to the background. The range chip sits on `bg-muted` (board `--code`).
- (b) Primitives and sizes: header `min-h-[38px] px-[11px] py-[7px] gap-2`, title `text-[13px] font-medium
  text-foreground`, the `· …` part `font-normal text-muted-foreground`, the title truncates on one line. Status uses
  `ToolRow`'s `StatusIcon` (8px pulsing `bg-primary` dot, success check). Chevron `ChevronRight` rotating on open, as
  `ToolRow`, placed last (board `▾` on the right). Rows keep `ToolRow`'s 11.5px mono name and muted preview (board
  12px `--t-meta`; kept, the package's row scale). No new shared primitive.
- (c) Legacy visuals: inside a group, the per-row card border and `my-1.5` margin go away (D7). Outside a group, and
  with `groupTools` off, rows are unchanged.

Kept differences (stated in the render check):
- The open row panel stays the package's Command/Args and Output sections, not the board's `Path / Range / Result`
  key-value rows. The ticket asks only for the summary preview and range; the panel already shows the full input.
- The `Working · 5 tool calls` status line, composer and sheets are not in this ticket (Non-Goals).
- Row text size 11.5px vs board 12px (package row scale from `add-expandable-tool-rows`).

Region map: tool group card, header, collapsed default, rows, range chip → this ticket. Composer dock, queue tray,
model/effort sheet, type scale, status line → the iOS app and the web console's own tickets.

Render recipe: `pnpm playground` (`scripts/playground.ts dev`) serves `playground/` with the packed packages, as in
`specs/changes/add-expandable-tool-rows/design.md`. The render task uses a new `Group tools` toggle and seeded reply.

## Reuse

Searched `origin/main` for `ToolGroup`, `groupTools`, `GroupedParts`, `group-`, `toolDetail`, `PREVIEW_KEYS`,
`StatusIcon`, `basename`, `steps`.

- `ToolRow.tsx` `StatusIcon` — extended: exported and reused for the group header (D4).
- `ToolRow.tsx` uncontrolled `details` pattern — copied for `ToolGroup` (D3).
- `ToolLine` (`Thread.tsx:387`) — left as is; rendered per call inside a group.
- `ThreadSlots` / `useThreadSlots` — extended with `groupTools` (D1).
- `toolDetail` / `PREVIEW_KEYS` (`lib/tool-detail.ts`) — extended (D6). Its input parsing (`parseObject`,
  `objectWithKeys`) is exported or shared with `tool-groups.ts` for the known-path read, so there is one parser.
- `MessagePrimitive.GroupedParts` (`@assistant-ui/react` 0.15.31) — used, not wrapped.
- `ToolItemsPanel.tsx` — unrelated (side panel of todo items); left as is.
- Sibling views: the default and labelled assistant layouts both use the same `ToolGroup` component; no duplicate.

## Tests

Unit tests by default (operator rule). No integration test.
- `lib/tool-detail.test.ts`: extend the key-order case and the path case; add one case for agy keys and the range.
- New `lib/tool-groups.test.ts`: the summary and verb classes are new behaviour no test checks.
- `components/Thread.test.tsx`: one new `describe("Thread groupTools")` with a few cases (collapsed group with header,
  by-name tool outside, flag off unchanged, open state kept across a streamed part, labelled layout).
- `components/Thread.layout.browser.test.tsx`: extend `Thread expandableTools row layout` style with one case: in a 390px
  thread the group header is one line within 40px, and an open group's row with a range chip stays one line.
- `src/readme.test.ts` already fails while the README lacks `groupTools`; no new test.

## Risks / Trade-offs

- **R1** `GroupedParts` group key falls back to `nodeKey` when parts carry no id → the restored-transcript parts in the
  package get ids from `toolCallId`; the open-state test streams a part into a live run to prove the element is kept.
  If the test shows a remount, key the group by its first part's `toolCallId` with a wrapper keyed element.
- **R2** `GroupedParts` leaf render must stay inside the part scope, or `AssistantText` reads the wrong part → it
  renders each leaf inside `MessagePartChildren` (core `MessageGroupedParts.js`), the same scope `Parts` uses; the text
  case in the Thread test covers it.
- **R3** Basename preview changes current `expandableTools` rows → a path from the input stays in Args and a separate
  `args.path` shows as its own panel line; README notes it; it is a `feat`, not a breaking API change.
- **R4** `groupBy` built per render defeats the tree memo → build it in `useMemo` on `toolsByName` (D2).
- **R5** Verb tables drift as harnesses add tools → unknown names count as `other`, which is still count-first.
