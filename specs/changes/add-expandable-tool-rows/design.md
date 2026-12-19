## Context

Recon at `shadowsongs-hub/ui` `origin/main @ a6f3d75`.

- `ToolLine` is `packages/chat/src/components/Thread.tsx:361-379`. It draws one `<p class="chat-tool ...">` with a
  `Wrench`/`FilePen` icon, `toolName · args.path` (truncated) and `ToolStatusIcon` (`Thread.tsx:381-387`). It is
  exported, and it is the `Fallback` tool component in both layouts (`Thread.tsx:2048`, `Thread.tsx:2145`).
- Opt-in features follow one pattern: a `Thread` prop, off by default, carried to module-level components in
  `ThreadSlots` (`Thread.tsx:227-236`, `copyAndHighlight` at `:235`), with its texts in `ThreadLabels`
  (`Thread.tsx:93-143`, defaults at `:145-170`). `copyAndHighlight` provides its labels through
  `CodeBlockLabelsContext` only while on (`CodeLabelsScope`, `Thread.tsx:642`).
- Copy is `useCopied` + `CopyButton` + `COPY_BUTTON_CLASS_NAME` in `components/CodeBlock.tsx:34-131`, over
  `copyText` in `lib/clipboard.ts` (works on plain HTTP).
- The package's own runtime (`components/chat-run.ts:131-151`) builds a tool part's `args` from the wire event:
  `path`, `input`, `card`. Its `result` is always the placeholder `"done"` (`chat-run.ts:166,414,451`). The wire
  `tool_result` event has no output (`chat-turn.openapi.json` `ToolResultEvent`, `additionalProperties: false`).
- The console builds its own parts. The console producer (merged in the console repo)
  captures a bounded, redacted `inputText` (≤500 chars: the `command` string for Bash, else compact JSON of the
  args) and `resultText` (≤2000 chars). Its design D7 maps them in `frontend/src/lib/inbox-chat.ts`:
  `args.inputText` when present, and `result` = `resultFields` when set, else `resultText`, else `"done"`.
- No timing reaches a tool part: neither the wire events nor the console producer carry a start time or a duration.
- README Optional features table: `packages/chat/README.md:199-252` (table at `:204`); the `Thread features` bullets follow at
  `:281`. `src/readme.test.ts` fails when a `Thread` prop is missing from the README.
- Tests: `Thread.test.tsx` (jsdom, `describe("Thread copyAndHighlight")` at `:4223` is the closest pattern);
  `Thread.layout.browser.test.tsx` runs in Chromium with real CSS and has `renderReady(speakers, messages, width)`.

Approved board (operator, Inbox gate 4eeb7e55, 2026-12-19): the console repo
`docs/design/console-v2/console-v2-pending-ux.html` on branch `docs/console-v2-pending-boards @ 23abd81`, scene
`?scene=q2`. Rendered and inspected at Desktop (notion-light, catppuccin-frappe) and iPhone 390 (catppuccin-frappe).

## Goals / Non-Goals

**Goals:**

- An opt-in `expandableTools` prop on `Thread`. Off, nothing changes.
- On, a tool line with detail draws as the board's expandable row in all six approved states.
- A tool line without detail stays today's line.
- Detail comes only from the props `ToolLine` already gets, in the shape the console producer sends.

**Non-Goals:**

- Capturing tool input or output in any backend (the console producer), or turning the row on in the console (The console follow-up).
- A wire or contract change. The package runtime keeps sending `result: "done"`; its rows show input only.
- App-specific tool cards. `toolsByName` components draw as today.
- Syntax highlighting in the panel.

## Decisions

### D1 [planner-decided, H3] One `Thread` prop, `expandableTools?: boolean`, carried in `ThreadSlots`

`Thread` takes `expandableTools = false`. It joins `ThreadSlots` beside `copyAndHighlight`, and `ToolLine` reads it
from `useThreadSlots()`. The board names the toggle `expandableTools`. `ToolLine` takes no new prop: an app
component that falls back to `ToolLine` inside `Thread` inherits the setting. Outside `Thread` the context is empty,
so `ToolLine` draws today's line.

Rejected:
- A `ToolLine` prop as well. The console uses `ToolLine` only as the `Fallback`, which `Thread` renders itself, so a
  second switch would have no caller.
- An object prop (`{ outputMaxHeight, … }`). The board fixes the bounds; nobody asked to tune them.
- A separate context. `ThreadSlots` already carries the other opt-in render switch (`Thread.tsx:235`).

### D2 [planner-decided, H3] What counts as detail, and where each part comes from

A pure helper `toolDetail(args, result)` in a new `lib/tool-detail.ts` returns `null` (no detail) or
`{ input, inputKind, preview, output }`:

- **Input.** `args.inputText` when it is a non-empty string. Else `args.input` when it is a plain object with at
  least one key (the package runtime's panel input). A string that parses as a JSON object, and an `args.input`
  object, are `inputKind: "args"` and the panel shows `JSON.stringify(value, null, 2)`. Any other string is
  `inputKind: "command"` and shows as given. A cut JSON string (the console producer ends a cut with `…`) does not parse,
  so it shows as given under `Command`; nothing is lost.
- **Preview.** For `command`, the input with runs of whitespace folded to one space (CSS truncates it). For `args`,
  the first string value of `command`, `file_path`, `path`, `notebook_path`, `pattern`, `url`, `query`, in that
  order; else `args.path`; else the compact JSON. With no input, `args.path` or empty.
- **Output.** `result` when it is a non-empty string other than `"done"`. `"done"` is the placeholder both the
  package runtime and the console producer use for "no text". An object `result` (the console producer's card `resultFields`) is not
  output: card tools draw through `toolsByName`.
- **Detail** is present when there is input or output.

Rejected:
- Reading the raw tool args (`args.command`). Neither producer puts them there; the console producer chose `inputText`.
- A per-tool preview table. the console producer D2 already rejected one for the same reason: it needs upkeep per tool.
- Treating every string `result` as output. `"done"` would then open an empty-looking panel on every row of the
  package runtime.

### D3 [planner-decided, H3] Duration is measured in the browser while the row is watched

No producer sends timing (Context). The board shows a tabular duration in the collapsed row, so the row measures
it: when a row first renders with `result === undefined`, it records `performance.now()`; when `result` arrives it
stores the elapsed time. While running the meta reads `labels.toolRunning` (`running…`). A row that was never seen
running (a restored transcript, or a burst replay that delivers the call and its result together) shows no
duration. `formatToolDuration(ms)` in `lib/tool-detail.ts`: below 1000 → `850ms`; below 60 s → `1.8s` (one
decimal); else `2m 05s`. The meta uses `tabular-nums`.

Rejected:
- Dropping the duration. It is an approved board element (state 1).
- A new `args.durationMs` key. No producer sends it, so the element would never show; adding it to the wire is a
  contract change outside this ticket.

Kept difference: restored rows show no duration. The render check states it.

### D4 [planner-decided, H3] The row is a native `<details>` with a `<summary>` head

`ToolRow` (new `components/ToolRow.tsx`) renders `<details class="chat-tool chat-tool-row group ...">` with the
head as `<summary>` and the panel after it. `data-status` stays on the root, as on today's line, so existing
selectors (`.chat-tool[data-status=...]`) keep matching. The open state is the element's own. The summary hides
the default marker (`list-none`, `[&::-webkit-details-marker]:hidden`) and draws `ChevronRight`, rotated 90° with
`group-open:rotate-90` (`motion-safe:transition-transform`). The Copy buttons sit in the panel, never in the
summary. Each output `<pre>` that can scroll gets `tabIndex={0}` and an `aria-label` of its section title, so a
keyboard user can scroll it.

Per `modern-web-guidance` `accordion`: "Build accordions from a set of adjacent `details` elements", and "Do not
put headings inside `summary`" (the section titles are plain text, not headings). The repo already uses
`<details>`/`<summary>` (`Thread.tsx:1677`). The closed panel stays in the DOM, so find-in-page reaches it.

Rejected: a `<button aria-expanded>` with React state (`ToolItemsPanel.tsx:251`). It needs its own state, id and
`aria-controls` for what `<details>` gives natively.

### D5 [planner-decided, H3] Labels: six new `ThreadLabels` keys, reuse `copy` and `copied`

New keys and defaults: `toolCommand: "Command"`, `toolArgs: "Args"`, `toolOutput: "Output"`,
`toolErrorOutput: "Error output"`, `copyOutput: "Copy output"`, `toolRunning: "running…"`. The input Copy button
reuses `copy` ("Copy") and both buttons reuse `copied` ("Copied"). `Thread` provides them to `ToolRow` through a
`ToolRowLabelsContext` (defaults built in) only while `expandableTools` is on, as `CodeLabelsScope` does. The doc
comments of `copy` and `copied` say they also serve `expandableTools`.

The board's section title reads `Command / Args` on every row. The row shows the one that applies (`Command` for a
command string, `Args` for an object). This is the same element with exact text; the render check states it.

Rejected: one `toolInput: "Command / Args"` key. It names two things where the row knows which one it shows.

### D6 [planner-decided, H3] Visual tokens map 1:1 to the package's theme utilities

See `## Visual Delta`. The board's `--card`, `--bg`, `--fg`, `--muted`, `--border`, `--destructive`, `--primary`
and `--success` are the theme's `card`, `background`, `foreground`, `muted-foreground`, `border`, `destructive`,
`primary` and `success`. `success` falls back to `primary` as `CodeBlock.tsx` does
(`var(--success, var(--primary))`).

### D7 [A1] Tests: unit by default, one browser case for the height bound

Per `AGENTS.md` "Tests" and the repo pattern of `add-theme-allowlist` D7. `toolDetail` and `formatToolDuration`
get a new unit file (new pure module, no existing test reaches it). Row behaviour extends `Thread.test.tsx` with a
new `describe("Thread expandableTools")` beside `describe("Thread copyAndHighlight")`. jsdom has no layout, so the
220px bound and the one-line truncation at 390px get one case in `Thread.layout.browser.test.tsx`. No integration
test: nothing here lives in wiring between services.

## Visual Delta

Board: the console repo `docs/design/console-v2/console-v2-pending-ux.html @ 23abd81`,
`?scene=q2`. States: (1) collapsed done, Bash and non-Bash; (2) collapsed running; (3) expanded done with Copy;
(4) expanded error; (5) output at the 220px bound; (6) no detail / flag off.

(a) **Surface elevation.** The row is `bg-card` with a 1px `border` and `rounded-lg` (8px), `overflow-hidden`,
inside the message (on `--background`, or inside the labelled card on `--card`). The open panel sits one level
down on `bg-background` with a `border-t`. Each section header is
`bg-[color-mix(in_srgb,var(--card)_65%,var(--background))]` with a `border-b`. The command `<pre>` is
`bg-[color-mix(in_srgb,var(--foreground)_2.5%,var(--background))]` with a `border-b`. The error output `<pre>` is
`text-destructive` on `bg-[color-mix(in_srgb,var(--destructive)_5%,var(--background))]`. A failed row's border is
`border-[color-mix(in_srgb,var(--destructive)_42%,var(--border))]`, uniform 1px; no thick accent edge. Nothing is
flattened to one surface.

(b) **Primitives and heights.** Head: `min-h-8` (32px), `px-2.5 py-1`, `gap-2`, `text-xs`, hover
`bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)]`. Chevron `ChevronRight` `size-3.5`
`text-muted-foreground`. Status: `Check` in `text-[color:var(--success,var(--primary))]`, `X` in
`text-destructive`, running = a 7px `rounded-full bg-primary motion-safe:animate-pulse` dot. Tool name:
`font-mono text-[11.5px] font-semibold text-foreground shrink-0`. Preview: `font-mono text-[11.5px]
text-muted-foreground truncate min-w-0 flex-1`. Meta: `font-mono text-[10.5px] tabular-nums text-muted-foreground
ml-auto shrink-0`. Section header: `px-2.5 py-1 text-[10.5px]`, title `font-semibold uppercase tracking-[0.06em]
text-muted-foreground`, Copy = the shared `CopyButton` with `variant="ghost"` and `COPY_BUTTON_CLASS_NAME` (h-6,
24px, the board's `.btn.sm`). `<pre>`: `m-0 px-[11px] py-[9px] font-mono text-[11.5px] leading-normal
whitespace-pre-wrap [overflow-wrap:anywhere] overflow-y-auto`; command `max-h-[92px]`, output `max-h-[220px]`.
Rows stack with `my-1.5` (the board's 6px group gap).

(c) **Legacy visuals.** With the flag on, a row with detail drops today's `Wrench`/`FilePen` leading icon and the
`· path` join; the chevron and the coloured status icon replace them. Rows without detail, and every row with the
flag off, keep today's `<p class="chat-tool">` line unchanged.

Board-only parts not built: the grey `state-tag` chips ("1 · Collapsed (Bash)" etc.) and the ON/OFF segmented
control are review annotations, not product UI. The iPhone frame hides the chips; at 390px the row keeps chevron,
icon, name, truncated preview and duration, as the board shows.

Render recipe: `pnpm playground` serves `playground/` with the packed packages (`scripts/playground.ts dev`). Task
4.3 adds an `Expandable tools` toggle and a seeded reply with the board's rows, then renders it.

## Reuse

Searched `origin/main` for `ToolLine`, `chat-tool`, `ToolStatusIcon`, `CopyButton`, `useCopied`, `copyText`,
`details`, `aria-expanded`, `max-h-`, `inputText`, `duration`.

- `ToolLine` (`Thread.tsx:361`): extended with one branch. The no-detail path is today's body, unchanged.
- `ToolStatusIcon` (`Thread.tsx:381`): left as is for today's line. The row's coloured icons are a separate small
  piece in `ToolRow.tsx`: the board colours them, and changing the shared one would change flag-off rows.
- `CopyButton`, `useCopied`, `COPY_BUTTON_CLASS_NAME` (`CodeBlock.tsx`): reused as is (`variant="ghost"`).
- `copyText` (`lib/clipboard.ts`): reused through `useCopied`.
- `ThreadSlots` / `useThreadSlots` and the `CodeLabelsScope` pattern: extended / copied for the labels.
- `ToolItemsPanel` disclosure (`ToolItemsPanel.tsx:251`): left as is; D4 explains why the row does not copy it.
- Sibling views: `ToolItemsPanel` rows and `ActionCard` draw no tool input or output, so no duplicated primitive
  exists to extract. No other component formats a duration (`git grep -n -i duration origin/main -- packages/chat/src`
  finds only the copied-timer comment).

## Risks / Trade-offs

- **R1** A real tool output that is exactly `done` shows no Output section -> accepted; both producers use
  `"done"` as the no-text placeholder (D2). README states the rule.
- **R2** Client-measured durations are missing after a reload, and can be small after a burst replay split across
  reads -> accepted (D3); a backend duration is a later contract change if wanted.
- **R3** A long output inflates the DOM even when closed -> bounded by the producer (the console producer caps 2000 chars).
- **R4** `Thread.tsx` grows -> the row lives in `ToolRow.tsx` and the helpers in `lib/tool-detail.ts`; `Thread.tsx`
  gains only the prop, the context value, the labels and one branch.

## Migration Plan

None. Additive release through release-please (`feat(chat)`). The console follow-up bumps the package in the console repo and
turns the prop on.
