## Context

Recon at `shadowsongs-hub/ui` `origin/main @ c202aec`, plus the open tool-groups branch
`@ 6630ef8` (not merged; it edits the same component).

- `LabelledAssistantMessage` is `packages/chat/src/components/Thread.tsx:2045-2132`. It runs two
  `MessagePrimitive.Parts` passes:
  - card pass (`Thread.tsx:2089-2091`): `tools: { by_name: cardTools, Fallback: ToolLine }`. `cardTools`
    (`:2059-2067`) maps every `toolsByName` tool to `NoTool`, except a `toolsInCard` tool, which keeps its component.
  - below-card pass (`Thread.tsx:2095-2100`): `Text: NoText`, `tools: { by_name: belowCardTools, Fallback: NoTool }`.
    `belowCardTools` (`:2069-2080`) maps a `toolsInCard` tool to `NoTool`.
- `NoTool` and `NoText` draw nothing (`Thread.tsx:374-381`). `ToolsByNameContext` (`:270`) and `ToolsInCardContext`
  (`:273`) carry `toolsByName` and the `toolsInCard` set.
- assistant-ui (installed `@assistant-ui/react@0.15.31`, `@assistant-ui/core@0.3.31`, the versions in
  `pnpm-lock.yaml`):
  - `resolveToolRender` (`core/dist/utils/resolveToolRender.js:3-9`) returns the registered tool UI first
    (`toolsState.toolUIs[toolName][0].render`), then the `by_name` component, then an MCP app renderer. `Fallback`
    applies only when all three are absent (`core/dist/react/primitives/message/MessageParts.js:164`). So a
    registered tool UI beats both `NoTool` entries and `Fallback: NoTool`, and draws in both passes. That is the bug.
    The same order lets an MCP app part draw in both passes too.
  - `tools: { Override }` (`MessageParts.d.ts:81-84`, `MessageParts.js:262-287`) draws every tool part through one
    component and skips `resolveToolRender`, so neither the registry nor the MCP renderer applies.
  - The registry is readable as typed state: `useAuiState((s) => s.tools.toolUIs)`
    (`core/dist/react/types/scopes/tools.d.ts:20`).
- The tool-groups branch adds a `groupTools` card pass through `MessagePrimitive.GroupedParts`. In it a registered
  tool UI draws inside the card (`if (part.toolUI !== null) return part.toolUI;`, commit `17f7d4b`), and its test
  "keeps a registered tool UI outside the groups in the default and labelled layouts" asserts the labelled
  registered UI only with `getAllByTestId(...).some(inside card)`, which tolerates the second copy below the card.
  It leaves the below-card pass as it is on `main`.
- The plain layout (`AssistantMessage`, `Thread.tsx:2174-2207`) has one pass, so a registered tool UI draws once,
  inline. It is out of scope.
- README labelled layout bullet: `packages/chat/README.md:567`. The `toolsInCard` bullet (`:290`) speaks only of
  `toolsByName` tools and stays as it is.

## Goals / Non-Goals

**Goals:**

- In the labelled layout a registered tool UI draws exactly once, with `groupTools` on or off.
- `toolsByName` and `toolsInCard` placement stays as it is today for tools with no registered UI.

**Non-Goals:**

- No new prop, and no option to move a registered tool UI below the card.
- No change to the plain layout or to the tool groups themselves.

## Decisions

### D1 [planner-decided, H3] A registered tool UI draws inside the card

The card pass keeps the registered tool UI at its part position. The below-card pass stops drawing it.

- This is where the card pass already draws it (assistant-ui precedence), where the tool-groups `groupTools` card
  pass draws it (`part.toolUI`, commit `17f7d4b`), and where the plain layout draws it (inline, at its part
  position). One place in every layout and mode.
- Rejected: draw it below the card, like a default `toolsByName` tool. That needs an `Override` in the card pass
  and in the tool-groups grouped dispatch, and it contradicts the tool-groups test that expects it in the card.
- Rejected: let `toolsInCard` decide for registered names too. `toolsInCard` is documented as a list of
  `toolsByName` names (README `:290`), so this widens a public prop's meaning for no asked need.

### D2 [planner-decided, H3] The below-card pass uses `tools: { Override: BelowCardTool }`

Only `Override` skips the registry (Context), so the below-card pass draws every tool part through one
module-level component, `BelowCardTool(props: ToolCallMessagePartProps)`:

- It reads `toolsByName` from `ToolsByNameContext`, the `toolsInCard` set from `ToolsInCardContext`, and whether the
  part's tool has a registered UI with `useAuiState((s) => s.tools.toolUIs[props.toolName]?.[0] !== undefined)`.
- It draws `toolsByName[toolName]` with the part props when that component exists, the name is not in
  `toolsInCard`, and the tool has no registered UI. Otherwise it returns `null`.
- The `belowCardTools` memo (`Thread.tsx:2069-2080`) goes, because `BelowCardTool` replaces it. `cardTools`, the
  card pass and the tool-groups grouped card pass stay as they are.
- A name that is both in `toolsByName` (not in `toolsInCard`) and registered draws once: the registered UI in the
  card, by assistant-ui precedence; `BelowCardTool` skips it.
- An MCP app part also stops drawing a second copy below the card, because `Override` skips the MCP renderer too.
- Rejected: keep `by_name` below and map registered names to `NoTool`. The registry still wins over `by_name`, so
  this changes nothing.
- Rejected: an `Override` component built in a `useMemo` closure. A module-level component reading the two
  existing contexts keeps a stable component identity with no memo, the pattern `AssistantText` and `ToolLine`
  already use (`useThreadSlots`, `Thread.tsx:357`, `:388`).

### D3 [planner-decided, H3] One test covers both modes; the tool-groups test tightens

- Add one parametrised test (`groupTools` off and on) next to `describe("Thread toolsInCard")`
  (`Thread.test.tsx:843`): a labelled reply with a registered tool UI draws it once, inside the card. It reuses the
  `toolUIs` prop on the `Chat` helper and the `makeAssistantToolUI` import that the tool-groups branch adds.
  A third parametrised case covers a name that is both in `toolsByName` and registered (drawn once, the registered
  UI).
- Tighten the tool-groups labelled assertion from `getAllByTestId("registered").some(...)` to one element inside
  the card, because the duplicate it tolerated is gone.
- No integration test: the behaviour is one component's render, which the jsdom test shows.

## Reuse

Search terms: `NoTool`, `belowCardTools`, `ToolsByNameContext`, `ToolsInCardContext`, `toolUIs`, `Override`,
`makeAssistantToolUI`, `useAssistantToolUI` (`git grep` on `origin/main` and the tool-groups branch).

- `NoTool`, `NoText`: left as-is (the card pass and the below-card `Text: NoText` keep them).
- `ToolsByNameContext`, `ToolsInCardContext`: reused by `BelowCardTool`, unchanged.
- `belowCardTools` memo: removed, replaced by `BelowCardTool` (D2).
- `cardTools`: left as-is.
- Tool-groups test helper (`Chat` `toolUIs` prop, `makeAssistantToolUI` import): reused by the new test.
- No existing `Override` use in the repo. No sibling view has a duplicate of this pass.

## Visual Delta

Small-change bypass: no board needed. The change removes a duplicate copy of a registered tool UI under the
labelled reply card. It adds no layout, element or state, and every other part draws as before. Render recipe:
`pnpm playground` (`package.json` `scripts.playground`). The playground registers no tool UI, so the render check
confirms the labelled layout is unchanged.

## Risks / Trade-offs

- **R1** The fix and its test touch the `groupTools` pass and the test helper that the tool-groups change adds, and
  that change is not merged -> this ticket's build waits on it (blocked-by link). Build on `main` after it merges.
  If its labelled test or helper moved, adapt the D3 edits to the merged names.
- **R2** An app that relied on a registered tool UI drawing below the card loses that copy -> it was a duplicate of
  the in-card copy, so no content is lost. The README states the place (task 2.1).
- **R3** `useAuiState` with a selector that returns a boolean re-renders only when the boolean flips -> a cheap
  per-part read, no object selector (objects never settle in the store, `Thread.tsx:2210`).
