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
| `ui` | `~/repos/ui` | `fix/draw-registered-tool-ui-once` | Code changes — LabelledAssistantMessage below-card pass, its test, README |
<!-- opsx:repos-table:end -->

## 1. Draw a registered tool UI once in the labelled layout

<!-- opsx:phase-summary:1:begin -->
**Goal**: Stop the below-card pass from drawing a runtime-registered tool UI a second time.
**Input**: main with the tool-groups (groupTools) change merged; LabelledAssistantMessage below-card pass uses by_name + Fallback: NoTool.
**Output**: Below-card pass draws through tools.Override with BelowCardTool; new parametrised test and tightened groupTools test pass.
**Validation**: pnpm test passes; the new test failed before task 1.2.
<!-- opsx:phase-summary:1:end -->


- [x] 1.1 In `packages/chat/src/components/Thread.test.tsx`, next to `describe("Thread toolsInCard")`, add one
      `it.each` test over three cases (D3): `groupTools` off, `groupTools` on, and `groupTools` off with the
      registered name also in `toolsByName`. Each renders the `Chat` helper with `speakers`, a `makeAssistantToolUI`
      registration passed as `toolUIs`, and a settled reply that has the registered tool call between two ordinary
      tool calls. See it fail on the current code (two copies).
<!-- opsx:tdd:1.1:begin -->
  - **Input**: pnpm exec vitest run packages/chat/src/components/Thread.test.tsx -t "registered tool UI"
  - **Expected Output**: Before task 1.2: the new cases fail (two registered elements). After task 1.2: all cases pass.
  - **Validation**: Each case finds exactly one registered element, inside .chat-message-card.
  - **Test Cases (behaviours to cover):**
    - TC1: Thread with speakers and a registered tool UI, a settled reply with the registered tool call between two ordinary calls; cases groupTools off and groupTools on → exactly one registered element in the DOM, inside .chat-message-card (and outside .chat-tool-group with groupTools on)
    - TC2: same render with groupTools off and the registered name also in toolsByName (not in toolsInCard) → exactly one element for that tool, the registered UI, inside .chat-message-card; the toolsByName component is absent
    - TC3: toolsByName and toolsInCard placement for tools with no registered UI → covered by "Thread toolsInCard draws a listed by-name tool inside the reply in the $layout layout"
<!-- opsx:tdd:1.1:end -->
- [x] 1.2 In `packages/chat/src/components/Thread.tsx`, add the module-level `BelowCardTool` and switch the
      below-card pass of `LabelledAssistantMessage` to `tools: { Override: BelowCardTool }`; remove the
      `belowCardTools` memo; update the component's doc comment to say a registered tool UI draws inside the card
      (D1, D2). Leave `cardTools`, the card pass and the `groupTools` grouped card pass as they are.
<!-- opsx:tdd:1.2:begin -->
  - **Input**: pnpm exec vitest run packages/chat/src/components/Thread.test.tsx
  - **Expected Output**: All Thread tests pass, including the task 1.1 cases and the existing toolsInCard and groupTools tests.
  - **Validation**: Zero failed tests; pnpm typecheck exits 0.
  - **Note**: Read the registry with a boolean selector: useAuiState((s) => s.tools.toolUIs[props.toolName]?.[0] !== undefined) (design R3).
<!-- opsx:tdd:1.2:end -->
- [x] 1.3 In the `groupTools` test "keeps a registered tool UI outside the groups in the default and labelled
      layouts", change the labelled assertion from `getAllByTestId("registered").some(...)` to exactly one element,
      inside `.chat-message-card` and outside `.chat-tool-group` (D3, R1).
<!-- opsx:tdd:1.3:begin -->
  - **Input**: pnpm exec vitest run packages/chat/src/components/Thread.test.tsx -t "keeps a registered tool UI outside the groups"
  - **Expected Output**: The tightened test passes after task 1.2.
  - **Validation**: The labelled branch asserts one registered element (getByTestId), inside the card, outside any group.
<!-- opsx:tdd:1.3:end -->

## 2. Docs and checks

<!-- opsx:phase-summary:2:begin -->
**Goal**: Document where a registered tool UI draws and prove the build is green and the layout unchanged.
**Input**: Phase 1 done.
**Output**: README speakers bullet updated; lint, typecheck, test and build green; UI evidence in the PR body.
**Validation**: pnpm lint && pnpm typecheck && pnpm test && pnpm -r build exit 0; PR body has ## UI evidence.
<!-- opsx:phase-summary:2:end -->


- [x] 2.1 In `packages/chat/README.md`, extend the `speakers` bullet (labelled layout): a tool with a registered
      tool UI (for example `useAssistantToolUI`) draws once, inside the card at its part position.
- [x] 2.2 Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm -r build`; all pass.
<!-- opsx:tdd:2.2:begin -->
  - **Input**: pnpm lint && pnpm typecheck && pnpm test && pnpm -r build
  - **Expected Output**: Exit code 0 for every command.
  - **Validation**: Zero lint errors, zero type errors, zero failed tests, every package builds.
<!-- opsx:tdd:2.2:end -->
- [ ] 2.3 Render check: run `pnpm playground`, turn on the labelled layout, and screenshot a reply with tool calls
      (notion-light and catppuccin-frappe). Confirm it matches the pre-change layout (Visual Delta: no visible
      change, the playground registers no tool UI). Write `## UI evidence` in the PR body with the screenshots.
<!-- opsx:tdd:2.3:begin -->
  - **Input**: pnpm playground; open the served URL; turn on the labelled layout; screenshot a reply with tool calls in notion-light and catppuccin-frappe
  - **Expected Output**: The labelled reply card and its tool lines look as before the change.
  - **Validation**: PR body has ## UI evidence with both screenshots.
<!-- opsx:tdd:2.3:end -->
- [ ] 2.4 Commit with a `fix(chat): ...` Conventional Commit message. No ticket key or private repository name in
      any file or commit message.

<!-- opsx:metadata:begin -->
---

## Enhancement Metadata

**Enhanced**: 2026-12-30
**Methodology**: Spec-Driven Development + TDD
**Enhancements Applied**:
- TDD Workflow Header
- Repositories & Branches table
- Phase summaries (Goal/Input/Output/Validation)
- Task-level TDD criteria on 5 task(s)
- 3 test case(s) across complex tasks
- 0 task(s) flagged [MANUAL] (blocking pause)
- 0 task(s) flagged [MANUAL-DEFER] (non-blocking)
- 0 task(s) flagged [OPS]
- 0 task(s) routed to Cross-Repo Follow-ups

**Status**: Ready for implementation.
<!-- opsx:metadata:end -->
