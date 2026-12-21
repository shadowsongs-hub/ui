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
| `ui` | `shadowsongs-hub/ui` | `fix/invalidate-feedback-send-on-close` | Code changes — FeedbackDialog session bump on close, one unit test |
<!-- opsx:repos-table:end -->

## 1. Ignore a send reply after close

<!-- opsx:phase-summary:1:begin -->
**Goal**: A send reply that lands after the dialog closes leaves the text and screenshots alone (D1, D2).
**Input**: origin/main @ 1cb5da7; FeedbackDialog.tsx effect bumps the session only on open.
**Output**: Session bumps on open and close; one new test in FeedbackDialog.test.tsx.
**Validation**: pnpm exec vitest run packages/ui/src/components/FeedbackDialog.test.tsx passes; pnpm lint and pnpm typecheck pass.
<!-- opsx:phase-summary:1:end -->


- [ ] 1.1 In `packages/ui/src/components/FeedbackDialog.test.tsx`, add the test "keeps the text and the
      screenshot when a send resolves after close": paste a PNG, type details, submit with a deferred send,
      click Cancel, resolve `{ ok: true }`, reopen. Expect the Details text and the "Screenshot to send" image,
      and no thanks line (D2). See it fail on `origin/main`.
<!-- opsx:tdd:1.1:begin -->
  - **Input**: FeedbackButton with a deferred send; a pasted PNG; Details text 'The chart is blank'.
  - **Expected Output**: After Cancel, resolve { ok: true }, reopen: Details still holds the text, the 'Screenshot to send' image is shown, no thanks line.
  - **Validation**: Test fails on origin/main (text cleared), passes after 1.2.
  - **Test Cases (behaviours to cover):**
    - TC1: open, paste PNG, type text, submit (deferred), Cancel, resolve { ok: true }, reopen → Details value is 'The chart is blank', 'Screenshot to send' image present, thanks line absent
    - TC2: reply lands after reopen → covered by 'ignores a late reply after the dialog was reopened' and 'ignores a late 429 after the dialog was reopened'
    - TC3: reply lands while dialog stays open → covered by 'shows the thanks line, then closes after 1500 ms'
<!-- opsx:tdd:1.1:end -->
- [ ] 1.2 In `packages/ui/src/components/FeedbackDialog.tsx`, make the `open` effect bump `session.current` on
      close as well as open; keep the close-timer clear (D1). Update the comment above it.
- [ ] 1.3 Run `pnpm lint`, `pnpm typecheck` and `pnpm exec vitest run packages/ui/src/components/FeedbackDialog.test.tsx`;
      all pass. Use a `fix(ui): ...` commit.

<!-- opsx:metadata:begin -->
---

## Enhancement Metadata

**Enhanced**: 2026-12-21
**Methodology**: Spec-Driven Development + TDD
**Enhancements Applied**:
- TDD Workflow Header
- Repositories & Branches table
- Phase summaries (Goal/Input/Output/Validation)
- Task-level TDD criteria on 1 task(s)
- 3 test case(s) across complex tasks
- 0 task(s) flagged [MANUAL] (blocking pause)
- 0 task(s) flagged [MANUAL-DEFER] (non-blocking)
- 0 task(s) flagged [OPS]
- 0 task(s) routed to Cross-Repo Follow-ups

**Status**: Ready for implementation.
<!-- opsx:metadata:end -->
