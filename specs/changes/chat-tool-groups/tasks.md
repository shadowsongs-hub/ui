<!-- opsx:tdd-header:begin -->
## Test rule for this change

A test case (TC) in this file names a behaviour that must hold. It is not a request for a new test function.

1. Before you write a test, find the tests that already drive the same code. Extend one, or add a parametrize row.
2. Write a new test function only for a behaviour that no existing test fails on.
3. See each new test fail without your change. A test that passes before the change proves nothing.
4. Cover every TC: with a new test, with an extended test, or with a note under the task, `covered by <test name>`.
5. State two numbers in the pull request: new unit test functions and added source lines. Above 5 new tests and above 1 test for each 10 added source lines, state the reason.
6. A task on a Makefile, a prompt, a document, a preset or a migration gets no unit test. Its proof is the command in its Validation line, run and quoted in the pull request.

The `testing` context has the full rules. It wins over any other test instruction in this file.
<!-- opsx:tdd-header:end -->

<!-- opsx:repos-table:begin -->
## Repositories & Branches

| Repo | Path | Branch | Role |
|------|------|--------|------|
| `ui` | `~/repos/ui` | `feat/chat-tool-groups` | Code changes — groupTools tool group, summary, tool-detail previews, tests, README, playground |
| `conductor-ios` | `~/repos/conductor-ios` | `docs/ios-chat-polish-board` | Not involved — holds the approved board (read only); iOS work is HARN-5173 |
| `agentic-conductor` | `~/repos/agentic-conductor` | `main` | Not involved — Conductor Web adopts the release in HARN-5178 |
<!-- opsx:repos-table:end -->

## 1. Tool detail previews and range

<!-- opsx:phase-summary:1:begin -->
**Goal**: Make agy and Codex rows readable: preview their keys, show basenames and a line range (D6).
**Input**: origin/main @ c202aec; tool-detail.ts with the old PREVIEW_KEYS.
**Output**: toolDetail with new keys, basename preview and range; ToolRow range chip; StatusIcon exported.
**Validation**: pnpm -C packages/chat exec vitest run src/lib/tool-detail.test.ts passes; pnpm typecheck exits 0.
<!-- opsx:phase-summary:1:end -->


- [ ] 1.1 In `packages/chat/src/lib/tool-detail.ts`: extend `PREVIEW_KEYS` with `CommandLine`, `AbsolutePath`,
      `TargetFile` and `Path` in the D6 order; fold whitespace for `CommandLine`; show a path-valued key (and the
      `args.path` fallback) as its basename; add `range: string | null` to `ToolDetail` from integer `StartLine` /
      `EndLine` (`L1–172`, `L5`, or null). Export the input parser so `tool-groups.ts` can share it (design Reuse).
<!-- opsx:tdd:1.1:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/lib/tool-detail.test.ts
  - **Expected Output**: All tool-detail cases pass, including the updated basename and range cases from 1.2
  - **Validation**: Zero failed tests; pnpm typecheck exits 0
<!-- opsx:tdd:1.1:end -->
- [ ] 1.2 In `packages/chat/src/lib/tool-detail.test.ts`: update the path-preview expectations to basenames and add the
      `range` field to the `toEqual` cases; add one case for agy input (`CommandLine`, `AbsolutePath` + `StartLine` /
      `EndLine`, `TargetFile`) (D6).
<!-- opsx:tdd:1.2:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/lib/tool-detail.test.ts
  - **Expected Output**: New and updated cases fail before 1.1 and pass after it
  - **Validation**: Zero failed tests after 1.1
  - **Test Cases (behaviours to cover):**
    - TC1: toolDetail({ inputText: '{"path":"src/a.py","start_line":2}' }) → preview 'a.py', range null; toolDetail({ input: { pattern: 'foo', path: 'src' } }) → preview 'src'; toolDetail({ path: 'a.md' }, 'out') → { input: null, inputKind: null, preview: 'a.md', range: null, output: 'out' } (updated existing cases)
    - TC2: toolDetail({ inputText: '{"CommandLine":"swift  test\n --filter X"}' }) → inputKind 'args', preview 'swift test --filter X'
    - TC3: toolDetail({ input: { AbsolutePath: '/r/App/Coding/ModelEffortSheet.swift', StartLine: 1, EndLine: 172 } }) → preview 'ModelEffortSheet.swift', range 'L1–172'; with only StartLine: 5 → range 'L5'; with EndLine only or non-integer lines → range null
    - TC4: toolDetail({ input: { TargetFile: 'C:\\src\\b.ts' } }) → preview 'b.ts'; { Path: 'src/dir/' } → preview 'dir'
<!-- opsx:tdd:1.2:end -->
- [ ] 1.3 In `packages/chat/src/components/ToolRow.tsx`: draw the range chip after the preview when `detail.range` is not
      null (D6 styling, one more `auto` grid column), and export `StatusIcon` (D4).

## 2. Group summary

<!-- opsx:phase-summary:2:begin -->
**Goal**: A pure count-first summary with verb classes and known-path dedup (D4, D5).
**Input**: Phase 1 parser export.
**Output**: lib/tool-groups.ts and its unit tests.
**Validation**: pnpm -C packages/chat exec vitest run src/lib/tool-groups.test.ts passes.
<!-- opsx:phase-summary:2:end -->


- [ ] 2.1 Add `packages/chat/src/lib/tool-groups.ts` with `toolVerb(name)`, `summarizeToolGroup(calls)` and
      `formatToolGroupSummary(summary)` per D4 (status rule, known-path dedup for read and edit, fixed verb order,
      plurals, running form with failed count).
<!-- opsx:tdd:2.1:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/lib/tool-groups.test.ts
  - **Expected Output**: All tool-groups cases from 2.2 pass
  - **Validation**: Zero failed tests; pnpm lint and pnpm typecheck exit 0
<!-- opsx:tdd:2.1:end -->
- [ ] 2.2 Add `packages/chat/src/lib/tool-groups.test.ts` with the D4 cases (TCs in this task's phase).
<!-- opsx:tdd:2.2:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/lib/tool-groups.test.ts
  - **Expected Output**: Cases fail before 2.1 exists and pass after it
  - **Validation**: Zero failed tests after 2.1
  - **Test Cases (behaviours to cover):**
    - TC1: formatToolGroupSummary(summarizeToolGroup(calls)) for 4 done calls read_file A, Read B, view_file C, mcp_repo_batch_search → '4 steps · 3 reads, 1 search'
    - TC2: 5 calls with 4 results and 1 result undefined → '5 steps · 4 done, 1 running'; with one of the 4 isError true → '5 steps · 3 done, 1 failed, 1 running'
    - TC3: known-path dedup: read_file twice on the same AbsolutePath plus Read on another file_path, all done → '3 steps · 2 reads'; Edit twice on one file_path plus file_change with no path → '3 steps · 2 edits'; Bash twice with the same command → '2 steps · 2 commands'
    - TC4: toolVerb cases: Bash, run_command, command_execution → command; Write, write_file, edit_file, file_change → edit; Grep, Glob, grep_search, mcp_x_batch_search → search; WebFetch → fetch; TodoWrite, unknown_tool → other
    - TC5: fixed order and singulars: done calls WebFetch, Bash, Edit a, Read b, Grep → '5 steps · 1 read, 1 edit, 1 search, 1 command, 1 fetch'; one done TodoWrite → '1 step · 1 other'
    - TC6: summarizeToolGroup on done calls where one isError true → failed count 1, done count reflects the rest (header text stays the verb form)
<!-- opsx:tdd:2.2:end -->

## 3. Grouped render in Thread

<!-- opsx:phase-summary:3:begin -->
**Goal**: Fold adjacent ordinary tool calls into a collapsed, stable ToolGroup behind groupTools (D1-D3, D7).
**Input**: Phases 1-2.
**Output**: ToolGroup.tsx, groupTools prop, GroupedParts render in both layouts, Thread and layout tests.
**Validation**: pnpm test passes (jsdom and Chromium browser tests); pnpm typecheck exits 0.
<!-- opsx:phase-summary:3:end -->


- [ ] 3.1 Add `packages/chat/src/components/ToolGroup.tsx`: an uncontrolled `<details class="chat-tool-group">`, closed by
      default, whose summary shows `StatusIcon`, the `formatToolGroupSummary` text (count part muted, one truncating
      line) and a rotating chevron; it reads its calls by `indices` from `message.content`; `data-status` is running,
      done or failed; rows inside draw flat (D3, D4, D7, Visual Delta).
- [ ] 3.2 In `packages/chat/src/components/Thread.tsx`: add the `groupTools` prop (default `false`, JSDoc beside
      `expandableTools`, the Thread doc comment line), carry it in `ThreadSlots` and the `slots` memo (D1).
- [ ] 3.3 In `Thread.tsx`: with `groupTools` on, render the default-layout parts pass and the labelled inside-card pass
      through `MessagePrimitive.GroupedParts` with a memoised `groupBy` and the D2 render dispatch
      (`indicator="never"`); leave the below-card pass and the flag-off path on `MessagePrimitive.Parts` (D2, R2, R4).
<!-- opsx:tdd:3.3:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/components/Thread.test.tsx
  - **Expected Output**: The new `Thread groupTools` cases from 3.4 pass, and every existing Thread case still passes
  - **Validation**: Zero failed tests; pnpm typecheck exits 0
  - **Note**: R1: if the open-state case shows a remount, key the group by its first part's toolCallId (design R1).
<!-- opsx:tdd:3.3:end -->
- [ ] 3.4 In `packages/chat/src/components/Thread.test.tsx`: add `describe("Thread groupTools")` with the cases in this
      phase's TCs.
<!-- opsx:tdd:3.4:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/components/Thread.test.tsx -t groupTools
  - **Expected Output**: Cases fail before 3.3 and pass after it
  - **Validation**: Zero failed tests after 3.3
  - **Test Cases (behaviours to cover):**
    - TC1: <Chat groupTools expandableTools initialMessages=[assistant: text, Read a.md, Grep x, Bash y (all with results), text]> → one details.chat-tool-group without the open attribute, data-status 'done', summary text '3 steps · 1 read, 1 search, 1 command', both text parts drawn outside it; clicking the summary opens it and shows 3 tool rows inside
    - TC2: groupTools with toolsByName={{ Special }} and parts [Read, Special, Bash] → two groups ('1 step · 1 read', '1 step · 1 command') and the Special component drawn between them, outside any group; same in the labelled layout with toolsInCard=['Special'] (Special inside the card, outside the groups)
    - TC3: groupTools off (default) with the same reply → no .chat-tool-group, today's tool lines (covered for row shape by the existing `Thread expandableTools` cases)
    - TC4: streamed run (steppedFetch): first tool part arrives without result → group header reads '1 step · 1 running' with data-status 'running'; user opens the group; a second tool part and the first result arrive → the same group element is still open and reads '2 steps · 1 done, 1 running'; when the run finishes the header shows the verb form and stays open
<!-- opsx:tdd:3.4:end -->
- [ ] 3.5 In `packages/chat/src/components/Thread.layout.browser.test.tsx`: add one case beside
      `Thread expandableTools row layout` for the group header and a ranged row in a 390px thread.
<!-- opsx:tdd:3.5:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/components/Thread.layout.browser.test.tsx
  - **Expected Output**: The new group layout case passes in Chromium
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: 390px NarrowApp with groupTools expandableTools and a finished run whose read has a 120-char AbsolutePath and StartLine/EndLine → the group summary height ≤ 40px and its title truncates on one line; after opening, the ranged row summary height ≤ 34px with the range chip fully visible; no element inside the container is wider than 391px
<!-- opsx:tdd:3.5:end -->

## 4. Docs, playground and render check

<!-- opsx:phase-summary:4:begin -->
**Goal**: Document the prop, demo it, and check the render against the approved board.
**Input**: Phases 1-3.
**Output**: README entries, playground toggle and seed, UI evidence in the PR body.
**Validation**: pnpm lint, pnpm typecheck, pnpm test, pnpm -r build and pnpm build pass; PR body has ## UI evidence.
<!-- opsx:phase-summary:4:end -->


- [ ] 4.1 In `packages/chat/README.md`: add a `groupTools` row to the options table and a bullet beside
      `expandableTools` (collapsed default, by-name tools outside, header text and verb classes, English-only text per
      D5); update the `expandableTools` bullet for the new preview keys, basename and range chip.
<!-- opsx:tdd:4.1:begin -->
  - **Input**: pnpm -C packages/chat exec vitest run src/readme.test.ts
  - **Expected Output**: README checks pass with the new `groupTools` prop listed
  - **Validation**: Zero failed tests
<!-- opsx:tdd:4.1:end -->
- [ ] 4.2 In `playground/src/App.tsx` and `playground/src/scripted-chat.ts`: add a `Group tools` toggle next to
      `Expandable tools`, passed as `groupTools` in both thread demos, and a seeded reply with a finished run
      (3 reads with agy `AbsolutePath` + `StartLine`/`EndLine`, one `mcp_x_batch_search`), a text part, a by-name or
      text break, and a running run (4 done, 1 running `run_command` with `CommandLine`).
- [ ] 4.3 Render check: run `pnpm playground`, turn on `Group tools` and `Expandable tools`, screenshot the seeded reply
      at desktop (notion-light, catppuccin-frappe) and 390px (catppuccin-frappe), and compare with the board's
      `.tool-group` regions (design Visual Delta). Fix mismatches. Write `## UI evidence` in the PR body with the
      screenshots and the kept differences listed in design.md.
<!-- opsx:tdd:4.3:begin -->
  - **Input**: pnpm playground; open the served URL; toggle Group tools and Expandable tools; screenshot at desktop (notion-light, catppuccin-frappe) and 390px (catppuccin-frappe)
  - **Expected Output**: Collapsed groups with count-first headers and a pulsing dot on the running group, matching the board's .tool-group regions; opened rows show basename and L-range chips
  - **Validation**: PR body has `## UI evidence` with the screenshots and the kept differences from design.md Visual Delta
<!-- opsx:tdd:4.3:end -->

<!-- opsx:metadata:begin -->
---

## Enhancement Metadata

**Enhanced**: 2026-12-30
**Methodology**: Spec-Driven Development + TDD
**Enhancements Applied**:
- TDD Workflow Header
- Repositories & Branches table
- Phase summaries (Goal/Input/Output/Validation)
- Task-level TDD criteria on 9 task(s)
- 15 test case(s) across complex tasks
- 0 task(s) flagged [MANUAL] (blocking pause)
- 0 task(s) flagged [MANUAL-DEFER] (non-blocking)
- 0 task(s) flagged [OPS]
- 0 task(s) routed to Cross-Repo Follow-ups

**Status**: Ready for implementation.
<!-- opsx:metadata:end -->
