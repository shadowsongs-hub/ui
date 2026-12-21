## Why

LIB-127: `FeedbackDialog` starts a new send session only when the dialog opens. A send that resolves
after the user closes the dialog (Cancel, Escape or the close button) still matches the current session.
Its success path then clears the description and the screenshots the dialog promises to keep.

## What Changes

- `FeedbackDialog` starts a new send session when the dialog closes, as well as when it opens. A reply to
  a send from a closed dialog is ignored.
- A unit test in `FeedbackDialog.test.tsx` covers: deferred send, close, resolve, reopen; the text and the
  screenshot are still there.

## Impact

- Code: `packages/ui/src/components/FeedbackDialog.tsx` (one effect), `packages/ui/src/components/FeedbackDialog.test.tsx`.
- Package: `@shadowsongs-hub/ui` patch release (`fix(ui): ...`). No API change. No visual change.
