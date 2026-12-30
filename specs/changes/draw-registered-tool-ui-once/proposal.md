## Why

In the labelled layout (`speakers` set), a reply draws its parts twice: once inside the reply card and once in a
second parts pass below it. assistant-ui gives a tool UI registered on the runtime (for example
`makeAssistantToolUI` or `useAssistantToolUI`) precedence over `by_name` and `Fallback` in both passes. So that tool
UI shows twice, inside the card and again below it. This happens with `groupTools` on or off, and it predates
`groupTools`. A registered tool UI must draw once.

## What Changes

- In the labelled layout, a registered tool UI draws once, inside the reply card at its part position. This is
  where it already draws in the card pass, and where the plain layout and the `groupTools` card pass draw it.
- The below-card pass no longer consults the runtime's tool UI registry. It draws only the `toolsByName` tools
  that are not in `toolsInCard` and have no registered tool UI. Every other tool part draws nothing there.
- A tool named in `toolsByName` that also has a registered tool UI draws once, the registered UI inside the card,
  matching assistant-ui's precedence.
- README: the labelled layout bullet says where a registered tool UI draws.
- No new prop, no API change. The plain layout is unchanged.

## Impact

- Code: `packages/chat/src/components/Thread.tsx` (`LabelledAssistantMessage` below-card pass).
- Tests: `packages/chat/src/components/Thread.test.tsx`.
- Docs: `packages/chat/README.md`.
- Release: a `fix(chat)` commit, so release-please opens a chat patch release (chat and chat-contract share one
  version).
- Order: builds after the open tool-groups change (`groupTools`) merges, because the fix and its test cover the
  `groupTools` card pass that change adds to the same component.
