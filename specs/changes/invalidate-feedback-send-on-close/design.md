## Context

Recon at `origin/main @ 1cb5da7`.

- `packages/ui/src/components/FeedbackDialog.tsx:105-109`: the effect returns early when `open` is false,
  so `session.current` grows only on open.
- `FeedbackDialog.tsx:185-201`: `handleSubmit` stores `sent = session.current` and drops the reply when
  `sent !== session.current`. On `ok` it clears the description and the screenshots and starts the close timer.
- So: open (session 1) → send → close (still 1) → reply → `sent === session.current` → text and screenshots
  are cleared while closed. Reopen shows an empty dialog.
- `FeedbackDialog.test.tsx:146-179` covers a reply that lands *after* reopen. No test covers a reply that
  lands while the dialog is closed.

## Goals / Non-Goals

**Goals:**
- A reply that lands after a close is ignored: the text and the screenshots stay, no status, no close timer.

**Non-Goals:**
- Aborting the in-flight request. `send` takes no abort signal; the request still reaches the server.
- Any change to the open path, the status reset or the success path while the dialog stays open.

## Decisions

- **D1 [planner-decided, H3]** Bump `session.current` on every change of `open`: drop the `if (!open) return;`
  guard so the effect runs on close too. Keep the `clearTimeout(closeTimer.current)` for both directions.
  Clearing a pending auto-close timer on close is harmless: the dialog is already closed.
  - Rejected: bump inside the `onOpenChange` handler. The parent owns `open`, and a parent can close the
    dialog without calling `onOpenChange`; the effect on `open` catches every close.
  - Rejected: an `AbortController`. It needs a `send` signature change (public API) for no extra user value.
- **D2** Test: add one test function next to "ignores a late reply after the dialog was reopened". It needs a
  screenshot and a reply that lands while closed, which no existing test fails on (per AGENTS.md Tests).
  Use `ok: true`, the path that clears state.
- **Small-change bypass (UI rule):** no layout, control, text or state is added. The fix changes only when a
  late reply is ignored, so no design board and no render check are needed.

## Reuse

- `session` ref and the `sent !== session.current` guard (`FeedbackDialog.tsx:91,185-201`): extended, not replaced.
- Test helpers `renderButton`, `openDialog`, `typeDetails`, `submit` and the deferred-send pattern
  (`FeedbackDialog.test.tsx:10-24,146-162`): reused.
- Search terms: `session.current`, `closeTimer`, `resolveSend`. No other copy of this logic in `packages/`.

## Risks / Trade-offs

- **R1** The mount effect now also runs with `open=false`, so the first session id is 1, not 0 -> ids are only
  compared for equality; the start value does not matter.
- **R2** The success path calls `onOpenChange(false)` after 1500 ms; the close bumps the session -> the reply
  was already handled, so nothing waits on that session.
