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
| `ui` | `~/repos/ui` | `feat/add-expandable-tool-rows` | Code changes — expandable ToolLine row in packages/chat, tests, README, playground |
<!-- opsx:repos-table:end -->

## 1. Detail and duration helpers

<!-- opsx:phase-summary:1:begin -->
**Goal**: Pure rules for what a tool part shows and how a duration reads (D2, D3).
**Input**: origin/main with @shadowsongs-hub/chat.
**Output**: lib/tool-detail.ts with toolDetail and formatToolDuration, unit-tested.
**Validation**: pnpm exec vitest run --project unit packages/chat/src/lib/tool-detail.test.ts passes.
<!-- opsx:phase-summary:1:end -->


- [x] 1.1 Add `packages/chat/src/lib/tool-detail.ts` with `toolDetail(args, result)` (D2) and
      `formatToolDuration(ms)` (D3). Pure functions, no React.
- [x] 1.2 Add `packages/chat/src/lib/tool-detail.test.ts` for both functions (new pure module, D7).
<!-- opsx:tdd:1.2:begin -->
  - **Input**: pnpm exec vitest run --project unit packages/chat/src/lib/tool-detail.test.ts
  - **Expected Output**: All cases pass; the file fails before 1.1 exists
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: toolDetail({ inputText: 'pnpm -C frontend run lint' }, undefined) → inputKind 'command', input and preview are the command, output null; a multi-line command gives a one-line preview with whitespace folded
    - TC2: toolDetail with args as JSON → inputKind 'args', input is the 2-space pretty JSON, preview picks by key order: { inputText: '{"path":"src/a.py","start_line":2}' } → 'src/a.py'; { input: { pattern: 'foo', path: 'src' } } → 'src' (path before pattern); { inputText: '{"n":1}', path: 'x.md' } → 'x.md'; { inputText: '{"n":1}' } → '{"n":1}'
    - TC3: toolDetail({ inputText: '{"a":"b…' }, 'done') → a cut JSON string stays inputKind 'command' with the raw text, output null
    - TC4: toolDetail output rule: result 'lint failed' → output 'lint failed'; result 'done', '', undefined or { ok: 'yes' } → output null
    - TC5: toolDetail no-detail cases → null: ({}, 'done'); ({ path: 'a.md' }, 'done'); ({ input: {} }, 'done'); ({ inputText: '' }, undefined); toolDetail({ path: 'a.md' }, 'out') → detail with preview 'a.md' and output 'out'
    - TC6: formatToolDuration → 0 → '0ms'; 850 → '850ms'; 1800 → '1.8s'; 59_940 → '59.9s'; 125_000 → '2m 05s'
<!-- opsx:tdd:1.2:end -->

## 2. The expandable row in `Thread`

<!-- opsx:phase-summary:2:begin -->
**Goal**: The opt-in expandableTools prop and the board's row (D1, D4, D5, D6).
**Input**: Phase 1 helpers; the approved board's six states.
**Output**: ToolRow.tsx; Thread prop, labels and ToolLine branch; Thread tests.
**Validation**: pnpm exec vitest run --project unit packages/chat/src/components/Thread.test.tsx passes.
<!-- opsx:phase-summary:2:end -->


- [x] 2.1 Add `packages/chat/src/components/ToolRow.tsx`: the `<details>` row (D4), its coloured status icon, the
      client-measured duration (D3), the Command/Args and Output sections with `CopyButton` + `useCopied` (ghost),
      and `ToolRowLabelsContext` with default labels (D5). Classes per `## Visual Delta` in `design.md`.
- [x] 2.2 In `packages/chat/src/components/Thread.tsx`: add the `expandableTools = false` prop with its doc
      comment (also in the JSDoc list above `Thread`), add it to `ThreadSlots` and the `slots` memo (D1), add the
      six label keys to `ThreadLabels` and `DEFAULT_THREAD_LABELS` and update the `copy`/`copied` comments (D5),
      provide `ToolRowLabelsContext` only while on, and in `ToolLine` render `ToolRow` when the flag is on and
      `toolDetail` returns detail. Leave the no-detail body byte-for-byte as today.
- [x] 2.3 Extend `packages/chat/src/components/Thread.test.tsx` with `describe("Thread expandableTools")`, beside
      `describe("Thread copyAndHighlight")`.
<!-- opsx:tdd:2.3:begin -->
  - **Input**: pnpm exec vitest run --project unit packages/chat/src/components/Thread.test.tsx
  - **Expected Output**: The new describe passes; each new case fails on origin/main first
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: Thread without expandableTools, tool event with a path → covered by 'sends a message and shows the user bubble, the reply and a done tool line' (today's `.chat-tool` line, text 'Read · notes/a.md')
    - TC2: Thread expandableTools, an imported assistant message whose tool-call part has args { inputText: 'pnpm run lint' } and result 'ok' → a `details.chat-tool[data-status=done]` row; the summary shows 'Bash' and 'pnpm run lint'; after a click on the summary the row is open and shows 'Command', 'Output' and 'ok'
    - TC3: Thread expandableTools, a part with args { path: 'a.md' } and result 'done' → today's `p.chat-tool` line with 'Read · a.md' and no `details` element
    - TC4: Thread expandableTools, a failed part (isError true, result 'boom') → row `data-status=failed`; open, it shows 'Error output' and 'boom'
    - TC5: Thread expandableTools, open row, click Copy and Copy output with navigator.clipboard.writeText mocked → writeText receives the input text, then the output text; the clicked button reads 'Copied'
    - TC6: Thread expandableTools with labels { toolOutput: 'Result', copyOutput: 'Copy result' } → the open row shows 'Result' and a 'Copy result' button
    - TC7: Thread expandableTools, a streamed run (Chat events: tool with input, then tool_result after a delay) → while running the row shows 'running…'; after the result the meta shows a duration matching /^\d+(ms|\.\ds)$/
<!-- opsx:tdd:2.3:end -->

## 3. Layout in Chromium

<!-- opsx:phase-summary:3:begin -->
**Goal**: Prove the 220px output bound and one-line truncation with real CSS (D7).
**Input**: Phase 2 row.
**Output**: One new case in Thread.layout.browser.test.tsx.
**Validation**: pnpm exec vitest run --project browser packages/chat/src/components/Thread.layout.browser.test.tsx passes.
<!-- opsx:phase-summary:3:end -->


- [x] 3.1 Extend `packages/chat/src/components/Thread.layout.browser.test.tsx` with one case for the output
      height bound and the one-line preview at 390px (D7).
<!-- opsx:tdd:3.1:begin -->
  - **Input**: pnpm exec vitest run --project browser packages/chat/src/components/Thread.layout.browser.test.tsx
  - **Expected Output**: The new case passes in Chromium; it fails on origin/main first
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: renderReady at 390px width with expandableTools and one tool part whose inputText is a 200-char command and result is 40 lines → the collapsed summary is one line (height ≤ 34px) and the preview's scrollWidth > clientWidth; after opening, the output pre's clientHeight is 220 and scrollHeight > 220; no element is wider than the 390px container
<!-- opsx:tdd:3.1:end -->

## 4. Docs, playground and render check

<!-- opsx:phase-summary:4:begin -->
**Goal**: Document the prop, render it against the board, and ship a feat(chat) release.
**Input**: Phases 1-3.
**Output**: README row and bullet; playground toggle and seeded rows; UI evidence in the PR body.
**Validation**: pnpm lint, typecheck, test, -r build and build pass; PR body has ## UI evidence.
<!-- opsx:phase-summary:4:end -->


- [x] 4.1 In `packages/chat/README.md`: add an `expandableTools` row to the Optional features table
      (`expandableTools` | Off), and a `Thread features` bullet that states the detail rules of D2 (`args.inputText`,
      `args.input`, `result` other than `"done"`), the no-detail fallback, the browser-measured duration (D3), the
      220px output bound, and the label keys of D5.
- [x] 4.2 In `playground/`: add an `Expandable tools` toggle next to `Copy and highlight`, wired to the
      `expandableTools` prop of both Thread views, and a seeded reply (through `runtime.thread.reset` with
      `ThreadMessageLike` tool-call parts carrying `args.inputText` and string `result`) that holds the board's rows:
      Bash done, non-Bash args done, Bash running, Bash done with JSON output, Bash failed, a 24-line output, and a
      tool with no detail.
- [ ] 4.3 Render check: run `pnpm playground`, turn the toggle on, and compare the seeded reply with the approved
      board (`console-v2-pending-ux.html?scene=q2` at agentic-conductor `23abd81`) in notion-light and
      catppuccin-frappe at desktop width and at 390px: all six states, collapsed and expanded. Fix mismatches.
      Turn the toggle off and confirm every row is today's line. Write `## UI evidence` in the PR body with the
      screenshots and the kept differences: no duration on restored rows (D3), `Command` or `Args` in place of
      `Command / Args` (D5), no review chips.
- [ ] 4.4 Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm -r build` and `pnpm build`. Commit as
      `feat(chat): ...` so release-please opens the `@shadowsongs-hub/chat` release.

<!-- opsx:metadata:begin -->
---

## Enhancement Metadata

**Enhanced**: 2026-12-19
**Methodology**: Spec-Driven Development + TDD
**Enhancements Applied**:
- TDD Workflow Header
- Repositories & Branches table
- Phase summaries (Goal/Input/Output/Validation)
- Task-level TDD criteria on 3 task(s)
- 14 test case(s) across complex tasks
- 0 task(s) flagged [MANUAL] (blocking pause)
- 0 task(s) flagged [MANUAL-DEFER] (non-blocking)
- 0 task(s) flagged [OPS]
- 0 task(s) routed to Cross-Repo Follow-ups

**Status**: Ready for implementation.
<!-- opsx:metadata:end -->
