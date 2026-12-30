# @shadowsongs-hub/chat

The package has the thread, the markdown replies, the tool lines and an assistant-ui adapter that
reads the NDJSON stream. The endpoint, the request body and the session storage come from the app.
Its companion package is `@shadowsongs-hub/chat-contract`, the chat turn contract. The two packages
share one version. The current version is `0.19.0`. <!-- x-release-please-version -->

## Install

### Packages

| Package | What |
|---|---|
| `@shadowsongs-hub/chat` | The thread, the markdown replies, the tool lines and the stream adapter |
| `@shadowsongs-hub/chat-contract` | The chat turn contract: the schema, the conformance runner and the `chat-conformance` command |

Both packages are MIT-licensed and published to npmjs.org. A release publishes both at the same version (see
[Releasing](https://github.com/shadowsongs-hub/ui/blob/main/docs/chat-package.md#releasing)).

Add the chat to an app with pnpm:

```bash
pnpm add @shadowsongs-hub/chat
```

### Docker

The Dockerfile in [`smoke/docker/Dockerfile`](https://github.com/shadowsongs-hub/ui/blob/main/smoke/docker/Dockerfile)
in this repo builds a Vite app with the chat installed. Copy the pattern into your app:

```dockerfile
# syntax=docker/dockerfile:1
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /app
COPY package.json ./
RUN pnpm install
COPY . .
RUN pnpm build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
```

The final stage holds only `dist/`, and the build needs no secret.

### Vite

Install the chat and its peers:

```bash
pnpm add @shadowsongs-hub/chat @assistant-ui/react react react-dom
pnpm add -D @tailwindcss/typography tailwindcss @tailwindcss/vite
```

Set `src/index.css` to these lines. The `@source` path is relative to this file:

```css
@import "tailwindcss";
@plugin "@tailwindcss/typography";
@source "../node_modules/@shadowsongs-hub/chat/dist";
```

Add the Vite plugin in `vite.config.ts`: `plugins: [react(), tailwindcss()]`, with `react` from
`@vitejs/plugin-react` and `tailwindcss` from `@tailwindcss/vite`.

A minimal thread page:

```tsx
import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { createChatAdapter, Thread } from "@shadowsongs-hub/chat";

const adapter = createChatAdapter({
  endpoint: () => "/api/chat",
  body: (request) => request,
  session: { load: () => null, save: () => {} },
});

export default function App() {
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-screen">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

### Next.js

Install the chat and its peers:

```bash
pnpm add @shadowsongs-hub/chat @assistant-ui/react react react-dom
pnpm add -D @tailwindcss/typography tailwindcss @tailwindcss/postcss
```

Use `postcss.config.mjs` with `plugins: { "@tailwindcss/postcss": {} }`.

Set `src/app/globals.css` to these lines. The `@source` path is relative to this file, so it has
two levels up:

```css
@import "tailwindcss";
@plugin "@tailwindcss/typography";
@source "../../node_modules/@shadowsongs-hub/chat/dist";
```

Import the stylesheet in `src/app/layout.tsx`. A minimal page renders the thread. It must be a client
component, so it starts with `"use client"`:

```tsx
"use client";

import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { createChatAdapter, Thread } from "@shadowsongs-hub/chat";

const adapter = createChatAdapter({
  endpoint: () => "/api/chat",
  body: (request) => request,
  session: { load: () => null, save: () => {} },
});

export default function Page() {
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <main className="h-screen">
        <Thread />
      </main>
    </AssistantRuntimeProvider>
  );
}
```

### Theme variables

The chat classes use the theme variables, such as `bg-primary`. Install `@shadowsongs-hub/ui` and import its stylesheet. It provides the variables and the 17 themes. Add the package as [packages/ui/README.md](../ui/README.md#install) describes:

```bash
pnpm add @shadowsongs-hub/ui react react-dom
```

Then import the stylesheet after Tailwind, and add the `@source` line so Tailwind scans the package, as [packages/ui/README.md](../ui/README.md#stylesheet) describes:

```css
/* src/index.css */
@import "tailwindcss";
@import "@shadowsongs-hub/ui/theme.css";
@source "../node_modules/@shadowsongs-hub/ui/dist";
```

Without the theme stylesheet the chat renders with no colours. The Queued tag on queued messages reads `--warning` and uses `--primary` when the theme has no `--warning`. The model switch warning reads `--warning` and its note reads `--success`, each with a `--primary` fallback. The decision layout of `ActionCard` reads `--warning` for pending, `--success` for applied, `--muted-foreground` for denied and `--destructive` for refused, and mixes these with the foreground for its text. The compact question and approval forms read the same tokens: the recommended chip's success border, the numbered code in `--muted-foreground`, the approval dot in `--warning` with its 40% border, and the closed dot in `--destructive`. With `copyAndHighlight` the code block reads `--code` (falling back to `--muted`), and its tokens read `--muted-foreground`, `--primary`, `--success`, `--destructive` and `--warning`, mixed with the foreground. With `userEventRow`, the event dot reads `--warning` and `--success` (each with a `--primary` fallback), `--destructive`, `--muted-foreground` (`muted`) and `--primary`.

## Use the thread

`createChatAdapter` builds the adapter. `Thread` renders the thread inside the assistant-ui runtime provider.

```tsx
const adapter = createChatAdapter({
  endpoint: () => "/api/chat",
  body: ({ message, sessionId }) => ({ message, sessionId }),
  session: {
    load: () => window.localStorage.getItem("app.chat.sessionId"),
    save: (sessionId) =>
      sessionId === null
        ? window.localStorage.removeItem("app.chat.sessionId")
        : window.localStorage.setItem("app.chat.sessionId", sessionId),
  },
});

const runtime = useLocalRuntime(adapter);

<AssistantRuntimeProvider runtime={runtime}>
  <Thread />
</AssistantRuntimeProvider>
```

An app keeps its own wrapper in `components/chat/`. The wrapper imports `Thread` from
`@shadowsongs-hub/chat` and passes its slots.

`restoring`: true while the app loads the stored session. The thread draws a skeleton in place of
the messages and disables the composer. Set it to `false` when the transcript is imported. See
[Restoring a stored session](#restoring-a-stored-session).

## Core behaviour

These core behaviours are on by default, with no prop:

- Scroll: the thread follows new text while the reader is at the bottom. A scroll up stops the follow, and a scroll back to the bottom resumes it. A send scrolls to the bottom. The root is bounded by its container's height, or by the viewport height when the container has none, so the composer stays on screen.
- Draft: unsent text is kept in `localStorage` per chat key, and restored on reload. A send clears it.
- Keys: Enter adds a new line, and Shift+Enter sends. A helper line under the input says so, and the input names it. An app input handles Enter first with `onEnter` from `useThreadComposerInput`. With `messageQueue` on, Shift+Enter queues while a run is active, ↑ edits the last queued message in an empty composer, and Esc stops the run. Without it, ↑ and Esc keep their default behaviour.
- Send and Stop: a Send or Stop click within 500 ms of a run starting or ending does nothing. A Stop whose `onStop` returns a Promise shows a disabled "Stopping…" button until the Promise settles, and no new turn starts before then.

Every action must settle, for example through the app's fetch timeout. A Promise that never settles keeps its button disabled.

## Optional features

An agent that installs or reinstalls the chat item reads this table and asks the operator which
features to turn on for its app.

| Feature | How to turn it on | Default |
| --- | --- | --- |
| `UserMessageHeader` | `UserMessageHeader={Component}` | Off |
| `UserMessageFooter` | `UserMessageFooter={Component}` | Off |
| `AssistantMessageHeader` | `AssistantMessageHeader={Component}` | Off |
| `AssistantMessageFooter` | `AssistantMessageFooter={Component}` | Off |
| `composerHeader` | `composerHeader={<Chips />}` | Off |
| `threadHeader` | `threadHeader={<StartedOn />}` | Off |
| `input` | `input={<ComposerPrimitive.Input />}` | Default input |
| `remarkPlugins` | `remarkPlugins={[remarkGfm, plugin]}` | `[remarkGfm]` |
| `markdownComponents` | `markdownComponents={{ strong: Bold }}` | Default code block |
| `markdownClassName` | `markdownClassName="... chat-markdown ..."` | Default markdown class |
| `queuedPosition` with `onQueued` | Feed `queuedPosition` from the adapter's `onQueued` | `null` |
| `readOnly` | `readOnly` | Off |
| `disabled` with `onStop` | `disabled`, and `onStop={() => stopTurn()}` | Off |
| `toolsByName` | `toolsByName={{ Propose: ProposeCard }}` | Default `ToolLine` |
| `toolsInCard` | `toolsInCard={["DecisionOffer"]}` | Off |
| `footer` | `footer={<Summary />}` | Off |
| `composerLabel` | `composerLabel="Ask the agent"` | "Message" |
| `speakers` | `speakers={{ user: "You", assistant: "Agent" }}` | Default layout |
| `showMessageTime` | `showMessageTime` | Off |
| `userEventRow` | `userEventRow={(m) => toneFor(m)}` | Off |
| `startingTurn` | `startingTurn={starting}`, set to `false` at the first event or when the start fails | Off |
| Context rows (`CONTEXT_KIND`) | `metadata.custom.kind = CONTEXT_KIND` on the row | Off |
| `mergeContextMessages` | Call it on the rows before `thread.import` or `thread.reset` | Off |
| `RemoteTurnNotice` | Render it above the thread | Off |
| Transcript restore (`transcriptToThreadMessages`, `createdAt`) | Import its result with `thread.import` | Off |
| `createFollowStream` | Pass it to `thread.resumeRun` | Off |
| `draftKey` | `draftKey="ticket-42"`, or `draftKey={null}` to turn drafts off | On, keyed by page path and query |
| `labels` | `labels={{ send: "Ask" }}` | Default texts |
| `density` | `density="compact"` | `"comfortable"` |
| `modelPicker` | `modelPicker={{ models, efforts, value, onChange }}` | Off |
| `modelPicker` dialog mode | `modelPicker={{ ..., mode: "dialog", tokens }}` | Off (`"selects"`) |
| `modelPicker` harness groups | `modelPicker={{ harnesses: [{ harness, label, models: [{ model, efforts }] }], value, onChange }}` | Off (flat `models` and `efforts`) |
| `chatTotal` | `chatTotal={{ model, costUsd }}` | Off |
| `emptyTemplate` | `emptyTemplate="Name the note."` | Off |
| `itemsPanel` | `itemsPanel={{ toolName, title, statusLabels }}` | Off |
| `messageQueue` | `messageQueue` or `messageQueue={{ items, onAdd, onEdit, onRemove, onFlush }}` | Off |
| `attachments` | `attachments`, and `adapters: { attachments: createImageAttachmentAdapter() }` on `useLocalRuntime` | Off |
| `copyAndHighlight` | `copyAndHighlight` | Off |
| `expandableTools` | `expandableTools` | Off |
| `groupTools` | `groupTools` | Off |
| `integratedComposer` | `integratedComposer` | Off |
| `contentMeasure` | `contentMeasure`, or `contentMeasure={960}` | Off |
| `modelChangeLine` | `modelChangeLine`, and `metadata.custom: { model, effort }` on each user message | Off |
| `ActionCard` decision props | `label`, `meta`, `rows`, `options` with `onPick`, `onSend`, `busy`, `result` | Off |
| `ActionCard` resolved row | `resolvedRow` | Off |
| `ActionCard` compact | `compact`, `question` | Off |
| Compact marker | The server sends `compact` events | Inert |

### Slots

`Thread` takes optional props. Left out, they render nothing and the thread looks as before.

- `UserMessageHeader`, `UserMessageFooter`: rendered around a user bubble. `<UserMessageHeader />` gets the `message`.
- `AssistantMessageHeader`, `AssistantMessageFooter`: rendered around an assistant message. The header goes before the Thinking row and the parts.
- `composerHeader`: a node above the input row, for example chips. `composerHeader={<Chips />}`
- `threadHeader`: a node at the top of the viewport, before the empty state and the messages. It is not rendered while restoring. `threadHeader={<StartedOn />}`
- `input`: a node that replaces the default input. Send and Stop stay. `input={<ComposerPrimitive.Input aria-label="Message" />}`
- `useThreadComposerInput(options?)`: a hook for an input rendered inside `Thread`, such as the one passed as `input`. It returns `hintId`, the id of the helper line, for `aria-describedby`, and `submit`, which sends the composer text as the Shift+Enter key does: idle it sends, and while a run holds `messageQueue` on it queues. Its `onEnter` runs on each Enter in the composer, with or without Shift, before the package acts. Call `event.preventDefault()` to stop the send and the new line. Enter from the Send button and the model picker also reaches `onEnter`, so check `event.target`. One input per thread: a second caller replaces the first. It throws outside `Thread`.

```tsx
function AppInput({ pickerOpen }: { pickerOpen: boolean }) {
  const { hintId } = useThreadComposerInput({
    onEnter: (event) => {
      if (pickerOpen) event.preventDefault();
    },
  });
  return <ComposerPrimitive.Input aria-label="Message" aria-describedby={hintId} />;
}

<Thread input={<AppInput pickerOpen={pickerOpen} />} />;
```
- `remarkPlugins`: the remark plugins for assistant markdown. It replaces `[remarkGfm]`, so include `remarkGfm` to keep it. `remarkPlugins={[remarkGfm, myPlugin]}`
- `markdownComponents`: component overrides for the markdown, merged over the default code block. `markdownComponents={{ strong: Bold }}`
- `queuedPosition`: the run's place in the line for a free slot, or `null`. While it is set, a status line above the composer reads "Waiting for a free slot (N ahead)". Feed it from `onQueued`.

Pass `remarkPlugins` and `markdownComponents` as module-level constants, so the markdown does not re-render.

### Thread features

Every prop here is optional. Left out, each prop keeps the default in the table above.

- `readOnly`: no composer, for a chat that cannot take a new message.
- `disabled`: disables the composer, for a turn this view does not stream. It shows no skeleton.
- `onStop`: called when Stop cancels a run, in addition to the runtime's cancel. `onStop={() => stopTurn()}`
- `toolsByName`: renders tool calls by tool name. Other tools keep the default `ToolLine`. `toolsByName={{ Propose: ProposeCard }}`
- `toolsInCard`: the names of `toolsByName` tools that draw inside the reply card, at their part position with the text, instead of below it. It takes effect with `speakers`. The plain layout already draws them inside the message. Off by default. `toolsInCard={["DecisionOffer"]}`
- `footer`: a node after the last message, inside the scroll area. It is not rendered while restoring.
- `startingTurn`: draws a running row after the last message while a turn has no event yet: the Thinking row, or with `speakers` the `<assistant> · replying` card with the Still writing dots. The row is not a message. It gives way to a running assistant message at the same place, so a runtime-driven send shows no second row. The app sets `startingTurn={false}` at the first event, or when the start fails, and the row goes with nothing left behind. The empty text does not show while the row does. Off by default.
- `draftKey`: the chat key of the unsent text. Unset, the key is the page path and query. `null` turns drafts off. An app with more than one chat on one URL passes its own key. `draftKey="ticket-42"`
- `modelPicker`: a controlled model and effort picker below the input row. The app keeps the value and sends it with each turn. `modelPicker={{ models, efforts, value, onChange }}`. The type is `ChatModelPicker`. It is disabled while restoring or disabled, and absent with `readOnly`. `mode: "dialog"` draws a button with the pair instead of the selects; it opens a dialog, and `onChange` runs once on confirm with the new pair. A model change shows a warning that the next reply re-reads the chat without cache, with the token count when `tokens` is set. An effort-only change shows a note that the cache is kept.
- `modelPicker` harness groups: set `harnesses` (a `ChatHarnessGroup[]`) instead of `models` and `efforts`. Each group has a `harness` id, an optional `label` (the heading, `harness` when unset) and `models`, and each model (`ChatHarnessModel`) has its own `efforts`; an empty `efforts` draws no Effort select. The Model select draws one `optgroup` per group. The value and every `onChange` carry `harness`, `model` and `effort` (`ChatModelChoice.harness`). A value without `harness` matches the first group that lists its model. The value must name a listed model. A model pick keeps the effort when the new model lists it, else takes its first effort, else sends `""`. Dialog mode names the pick as `Label · model · effort`. A harness change counts as a model change. Without `harnesses`, the picker is the flat one above.
- `copyAndHighlight`: highlights the code blocks of assistant replies, and adds Copy to them. It is off by default, and with it off the code block is the same as before. On, each fenced block has a header with its language (when the fence names one) and a Copy code button. The code is coloured from the theme variables, and a long line scrolls inside the block. Copy code copies the block's exact text, without the newline before the closing fence. Each finished reply with text also gets a Copy reply button under it, which copies the reply's markdown source. After a copy each button reads Copied, with a check, for 3 seconds. Both buttons work on a plain HTTP page, where the Clipboard API is missing. The highlighting covers the common Prism languages, such as `js`, `ts`, `python`, `json` and `sql`, plus `bash`, `sh` and `shell`. Other languages show as plain text with their label and Copy. An app `SyntaxHighlighter` in `markdownComponents` replaces the highlighted block and its Copy button, and Copy reply stays. The texts are the `labels` keys `copy`, `copyCode`, `copied` and `copyReply`.
- `expandableTools`: draws a tool call that has input or output as an expandable row. Off by default, and with it off, or for a call with neither, the tool line is the same as before. The row reads `args.inputText` (a command string, or a JSON object as text) or else `args.input` (an object) for the input, and a string `result` other than `"done"` for the output; `"done"` is the placeholder for no text, so it shows no Output section. The summary holds the chevron, the status, the tool name and a one-line preview (the first of `command`, `CommandLine`, `file_path`, `AbsolutePath`, `TargetFile`, `path`, `Path`, `notebook_path`, `pattern`, `url` or `query` in a JSON input, else `args.path`), truncated by CSS. A path preview shows only the file's basename: a path from the input stays in the Args panel, and a separate `args.path` shows as its own line in the panel without changing the input. When `StartLine` and `EndLine` are integers a line-range chip (`L1–172`, or `L5`) follows the preview. The panel shows the Command or Args and the Output, each with a Copy button, and the output scrolls inside 220px. A failed call shows its output as Error output with a destructive tint. The duration is measured in the browser while the row is open on the page: it reads `running…` until the result arrives, then shows the time, and a restored transcript shows no duration. The texts are the `labels` keys `toolCommand`, `toolArgs`, `toolOutput`, `toolErrorOutput`, `copyOutput` and `toolRunning`, and the `copy` and `copied` keys for the Copy buttons.
- `groupTools`: folds each run of adjacent ordinary tool calls in an assistant message into one collapsed group card. It is collapsed by default while running and when finished, and the user's open or closed choice stays while the turn streams. By-name `toolsByName` tools and tools with a registered tool UI (for example a `useAssistantToolUI` or toolkit renderer) stay outside the groups and break a run. The header is count-first: running reads `5 steps · 4 done, 1 running` (a non-zero failed count joins before running), finished reads `4 steps · 3 reads, 1 search`, and it never lists raw tool names. Claude, Antigravity and Codex tool names map to read, edit, search, command, fetch and other, and repeated reads or edits of one known path count once. The header text is English only and is not in `labels`. Opened, the group shows its individual rows (expandable with `expandableTools`). Off by default.
- `modelChangeLine`: draws a line above a user message whose `metadata.custom.model` and `metadata.custom.effort` differ from the previous operator message's pair. Off by default. See [Model change line](#model-change-line). `modelChangeLine`
- `userEventRow`: draws a user message as a board-style event row (a dot in the returned `ChatEventTone`, optional time when `showMessageTime` is on, and text parts, with no bubble or speaker label) when the callback returns a tone (`"warning" | "success" | "destructive" | "muted" | "primary"`), or `null` to keep the normal row. Draws the same in both plain and `speakers` layouts. Event rows carry no model stamp and therefore suppress `modelChangeLine` on the immediately following user message. The function must be pure and total. Off by default. `userEventRow={(m) => toneFor(m)}`
- `attachments`: image attachments in the composer, up to 4 PNG, JPEG, GIF or WebP images per message, each 10 MB or smaller. It draws an attach button at the start of the input row, a row of 64px previews with a Remove button, and the reason a file is refused in the composer's alert line. Both steps go in one place: pass `attachments` to `Thread`, and pass the adapter to the runtime. The limits are the exports `IMAGE_ATTACHMENT_TYPES`, `MAX_ATTACHMENTS` and `MAX_ATTACHMENT_BYTES`, for an app that checks files before they reach the composer.

  ```tsx
  const runtime = useLocalRuntime(chatAdapter, {
    adapters: { attachments: createImageAttachmentAdapter() },
  });
  <Thread attachments />;
  ```

  Send and Shift+Enter need text with the images. Queue does not take images, so while a run holds `messageQueue` on, Queue keeps the text and the images in the composer. The images go to the app with the message, as multipart (see [Chat turn contract](#chat-turn-contract)). Images on a sent message, and on a restored one, show whether or not `attachments` is on. Drafts keep text only.
- `integratedComposer`: draws the composer as one box, the Console v2 Track 3 layout. The textarea sits on top, inside a bordered card, and one bar below it holds attach and the model picker on the left and the send-key hint and Send on the right. While a run holds `messageQueue` on, Stop and Queue take Send's place. On, Cmd+Enter and Ctrl+Enter also send, after the app `onEnter`; Shift+Enter still sends and Enter still adds a line. `labels.sendKey` sets the hint text (default `⌘↵`; an app on Windows passes `"Ctrl↵"`), and the hint is hidden on phones. The helper line becomes screen-reader only, so the input still names its keys. An app `input` should drop its own border and background inside the box. Off by default.
- `contentMeasure`: centres the messages and the composer content at a reading width, while the viewport and its scrollbar stay full width at the pane's right edge. `true` caps at the board's 780px, and a number caps at that px; the board range is 780 to 960. The messages sit in one `chat-thread-inner` column, for app CSS, and the composer content takes the same width and centre. It also sets the integrated composer column width. Off by default. `contentMeasure` or `contentMeasure={960}`
- `chatTotal`: a cost line above the messages. `chatTotal={{ model: "opus", costUsd: 1.42 }}` shows `opus · $1.42`. The app passes new values after each turn. The type is `ChatTotal`. Optional `effort` and `tokens` join the line: `{ model: "Opus", effort: "high", tokens: 48200, costUsd: 0.84 }` shows `Opus · high effort · 48.2k tokens · $0.84`. Tokens read `1 token`, `950 tokens`, `6k tokens`, `48.2k tokens` or `1.2M tokens`. `formatChatTotal(total)` returns that line as a string, so an app can draw it in its own header and pass no `chatTotal` to the Thread.

#### Items panel

`itemsPanel` draws a collapsible list of the items of the newest call of one tool in the thread. It is off unless the app passes it. It draws nothing until a call gives a list. By default it is a strip above the messages, under the cost line.

- `toolName`: the tool whose newest call feeds the panel, for example `"Scope"` or `"TodoWrite"`.
- `title`: the panel title.
- `statusLabels`: the text for each status, for example `{ in_scope: "In scope" }`. A status with no entry shows as sent.
- `toItems`: maps the call's input to items. The default reads `input.items`. Return `null` when the input has no list.
- `placement`: `"top"` (default) is the strip. `"side"` is a 300px column on the right of the thread, full height, with a header, a count and a collapse button. Collapsed, it is a 48px rail. Use `"side"` only where the container has room, since the thread keeps the rest of the width. The type is `ToolItemsPanelPlacement`.
- `statusIcons`: side only. The icon for each status, drawn at the start of each row, for example `{ in_scope: <CheckIcon aria-hidden /> }`. The row names the icon with its status label. A status with no icon shows its label as text.
- `struckStatuses`: side only. The statuses whose titles show struck through and muted, for example `["out_of_scope"]`.
- `checklist`: side only. A Before Apply checklist drawn above the topics. Off when unset, and the panel then looks as it did before. The type is `ToolChecklistConfig`, with `items` and `labels`. With `placement` unset or `"top"` it is ignored. With a checklist, the side panel draws even while no call gives a list. Its count is then `0`, and the topics are not drawn.

#### Checklist

Each item is a `ToolChecklistItem`: `id` (drawn before the title, for example `"C1"`), `title`, and `mark`. The mark is one of four values:

- `"ticked"`: the item is marked. `note` is the quote, drawn in quotes. `source` follows it, for example `"you, 14:02"`. Without a `note`, the row has no note line.
- `"na"`: not applicable. `note` is the reason, drawn after the N/A prefix.
- `"unmarked"`: not marked. `note` is an optional note. With `blocks: true` the item blocks, and the row reads as a blocker.
- `"refused"`: the tick was refused. `note` is the reason. A refused item always blocks.

Blocking is the only rule the package applies. An item blocks when it is `"refused"`, or `"unmarked"` with `blocks: true`. `blocks` on a ticked or N/A item is ignored.

The header status comes from `checklistStatus(items, labels)`, which returns `{ text, tone }`. A blocking item gives `labels.blocked(count)` in the warning tone. Otherwise, with at least one item and every item ticked or N/A, it gives `labels.ready` in the success tone. Otherwise it gives `labels.progress(marked, total)` in the muted tone, where `marked` counts the ticked and N/A items.

`labels` has every text the section draws. The package has no default text, so the app passes all of them:

- `title`: the section heading, for example `"Before Apply"`.
- `topics`: the heading drawn over the topics, for example `"Topics"`.
- `ticked`, `notApplicable`, `unmarked`: the icon names, for example `"Ticked"`, `"Not applicable"`, `"Not marked"`.
- `naPrefix`: the note prefix of an N/A item, for example `"N/A"`.
- `blocks`: the icon name and note prefix of a blocking item, for example `"Blocks the shape"`.
- `refused`: the note of a refused item, for example `"tick refused"`.
- `progress(marked, total)`, `blocked(count)`: the header status functions.
- `ready`: the header status when every item is ticked or N/A, for example `"Ready to propose"`.

The note of a blocking unmarked item reads `labels.blocks`, then the note, or else `labels.unmarked` in lower case. So `"Not marked"` reads `not marked`.

```tsx
const labels: ToolChecklistLabels = {
  title: "Before Apply",
  topics: "Topics",
  ticked: "Ticked",
  notApplicable: "Not applicable",
  unmarked: "Not marked",
  naPrefix: "N/A",
  blocks: "Blocks the shape",
  refused: "tick refused",
  progress: (marked, total) => `${marked} of ${total} marked`,
  blocked: (count) => `${count} block${count === 1 ? "s" : ""} the shape`,
  ready: "Ready to propose",
};

<Thread
  itemsPanel={{
    toolName: "Discussed",
    title: "Discussed",
    placement: "side",
    checklist: {
      labels,
      items: [
        { id: "C1", title: "Logic stated", mark: "ticked", note: "Yes, agree.", source: "you, 14:11" },
        { id: "C2", title: "Later work filed", mark: "na", note: "Nothing was moved out of v1." },
        { id: "C3", title: "Assumptions confirmed", mark: "unmarked", blocks: true },
      ],
    },
  }}
/>;
```

`checklistStatus(items, labels)` is the header rule above. It is exported, so an app can reuse it.

The side panel shows a summary line above the list, from `toolItemsSummary(items, statusLabels)`: the count per status, such as `3 in scope · 1 open · 1 out of scope`. Statuses come in the key order of `statusLabels`, then unknown statuses in first-seen order. Zero counts are left out. Each label is lowercased, so `"API ready"` reads `api ready`. Write labels that read well in lower case, or draw your own panel from `latestToolItems` and `toolItemsSummary`.

```tsx
<Thread
  itemsPanel={{
    toolName: "Discussed",
    title: "Discussed",
    statusLabels: { in_scope: "In scope", open: "Open", out_of_scope: "Out of scope" },
    placement: "side",
    statusIcons: { in_scope: <CheckIcon aria-hidden="true" /> },
    struckStatuses: ["out_of_scope"],
  }}
/>
```

The default input shape is:

```json
{ "items": [{ "title": "Full-text search", "status": "in_scope", "note": "Titles first" }] }
```

`note` is optional. An item without a string `title` and `status` is dropped. A `note` that is not a string is dropped, and the item stays.

For Claude Code's `TodoWrite`, pass `toItems={todoWriteItems}`. It maps `todos[]` to items. `activeForm` is the note, and it shows only while a todo is `in_progress`.

```tsx
<Thread
  itemsPanel={{
    toolName: "TodoWrite",
    title: "Todos",
    statusLabels: { completed: "Done", in_progress: "Doing", pending: "To do" },
    toItems: todoWriteItems,
  }}
/>
```

The panel reads the call's `input`. The `tool` event and the transcript tool part take an optional `input` for this. A producer must send `input` on the `tool` event, and store it in the transcript, for the panel to fill. Send it only for a tool that feeds a panel. A write call can carry a whole file.

The `tool` event and the transcript tool part also take an optional `card`: an app-defined summary card for the call, an object of string values. The thread keeps it on the tool call part as `args.card`, so an app's tool slot can read it.

`ToolItemsPanel` is the panel that `itemsPanel` draws. `parseToolItems` is its default `toItems`, and `latestToolItems(messages, toolName, toItems)` returns the items of the newest call of a tool, or `null`.

### Action cards and pending buttons

- `ActionCard`: one controlled card for an app action, such as a proposed change or a gate. Its `state` is `pending`, `applied`, `denied` or `refused`. Render it from a tool view, `toolsByName={{ Propose: ProposeCard }}`, and set `state` from the server's answer. The card never changes it by itself. While an action runs, every button in the card is disabled. After it settles, the buttons stay disabled until `state` changes.
  Setting `label` draws the decision layout: a header with `label` and `meta`, a border in the state's tone, the buttons right-aligned with Deny before Apply, and the end line at the bottom. In a final state the end line shows `result` when it is set, else the state text, such as `Refused: reason`. `rows` draws a labelled list before `children`. `options` with `onPick(id)` draws one button per option, and the recommended option (`recommended: true`) is the primary button and comes last. `onSend(answer)` draws an answer field with a Send button, which sends the trimmed text. Each of these runs through the same pending and lock rules as Apply. `busy` disables every button and the field, and sets `aria-busy` on the card. The type forbids the pairs that cannot combine: `options` and `onSend` with Apply, Deny, Undo, `rows` or each other, `meta` without `label`, and `result` with `reason`.
  Setting `resolvedRow` draws a one-line row for `applied` and `denied`: the state word, a dot, the title (truncated), `result` at the end, and Undo on the applied line when `onUndo` is set. The word shows once. Undone is `denied` with `labels.denied: "Undone"`. Pending and refused cards draw as before, with or without `resolvedRow`. Off by default, so cards that do not set it keep their layout.
  Setting `compact` draws the inline form instead, for a question in the agent's message text or a compact approval. With `options` and `question` (such as `"Q1"`), a pending card draws one small row: the question code in mono, then one pill chip per option with the recommended chip marked. The title is visually hidden and names the group. A chip click calls `onPick(id)` when `onPick` is set. Without `onPick`, the chip appends `"<question> <id>"` (or `"<id>"`) as an ordinary user message through the thread, so render such a card as a tool view inside a `Thread`. The chips stay disabled until `state` changes, and while the thread runs. An `applied` or `denied` question draws one answered line: a dot, the code, `labels.answered` (default `"answered"`) or `labels.denied`, then `result`. With `onApply`/`onDeny`, a pending card draws one approval line: a warning dot, `labels.needsOk` (default `"Needs your OK"`), the truncated title, Deny then Approve, and `children` below as the exact call. Approve uses `labels.approve` (default `"Approve"`) and `labels.approving`. An `applied` or `denied` approval draws the resolved row as if `resolvedRow` were set. A `refused` card draws the same compact line with the reason and no buttons, for both forms. With `onSend`, `compact` keeps today's layout, and `label`, `meta` and `rows` are not drawn in the compact forms.
- `PendingButton`: a `Button` that runs `onAction`, for a Retry, a file or a hand-back. While the action runs it is disabled and shows a spinner. A failure shows its reason after the button.
- `usePendingAction(action)`: the same pending and error state for a control the item does not draw.
- `readActionError(response)` (from `chat-run.ts`): the server's reason for a failed action. Use it as `if (!response.ok) throw new Error(await readActionError(response));`.

`ToolLine` is exported, so an app's tool component can fall back to it.

### Context rows

A message whose `metadata.custom.kind` is `CONTEXT_KIND` renders as a collapsed "Context sent to agent"
row, with each text part on its own line. It is not a bubble, so the user slots do not render on it.
`CONTEXT_KIND` comes from `@shadowsongs-hub/chat`, with `formatMessageTime` and
`formatFullMessageTime`.

`mergeContextMessages` merges each run of adjacent context rows into one row. The merged row's content is the
parts of every row in the run, in order. The merged row keeps the first row's id and time. An assistant message or a bubble ends a run.
Assign ids after the merge when they depend on position:

```ts
import { CONTEXT_KIND, mergeContextMessages } from "@shadowsongs-hub/chat";

export function toThreadMessages(rows: Row[]): ThreadMessageLike[] {
  const entries: ThreadMessageLike[] = rows.map((row) => ({
    id: row.id,
    role: "user",
    content: [{ type: "text", text: row.text }],
    metadata: { custom: row.isContext ? { kind: CONTEXT_KIND, time: row.time } : { time: row.time } },
  }));
  return mergeContextMessages(entries).map((message, index) => ({
    ...message,
    id: `restored-${index}`,
  }));
}
```

### Compact marker

The server sends `{ "type": "compact", "trigger": "auto" | "manual" | "idle" }` when the session is compacted
(contract 1.5.0, `idle` 1.6.0). `idle` means the backend compacted an idle chat before its prompt cache expired. The adapter adds a data part named `COMPACT_PART_NAME` (`"compact"`) to the reply, at its
place among the parts, with `data: { trigger, time }`. `time` is the browser's receive time. A transcript part
`{ type: "compact", trigger, createdAt? }` restores the same part, and `createdAt` gives its time.
The thread draws a separator row there. The text is `labels.compactAuto` for `auto`, `labels.compactManual`
for `manual` and `labels.compactIdle` for `idle`. With `showMessageTime` the row shows the time too. Every message before the newest marker draws
at opacity 0.45, with the class `chat-message-compacted`. With `speakers`, the rows draw above the reply card,
one per compact part, so a compact mid-reply shows before the card, not between its texts. A reply made only of
compact parts draws the row alone. Without a compact event the thread draws nothing new, and no prop turns it on.
An app that reads `message.content` itself sees a `data` part, so it must skip the part it does not know. An app
with its own `markdownComponents` or tool slots never sees the part.

### Model change line

With `modelChangeLine`, the thread draws a line above a user message whose pair differs from the pair of the
previous operator message. The pair is the message's `metadata.custom.model` and `metadata.custom.effort`,
both strings. The app sets them on each user row. The package does not stamp them.

- A model change (the models differ): "Model changed from sonnet · medium to opus · medium. The next reply re-reads this chat without cache."
- An effort change only: "Effort changed from opus · medium to opus · high. The cache is kept."

An operator message is a user row whose `metadata.custom.kind` is not `context`. The line compares the message
with the nearest earlier operator message. Assistant messages and context rows between them do not count. If
that earlier message lacks a string `model` or a string `effort`, no line draws, even when an older message has a
pair. Equal pairs draw nothing, and a context row never draws a line. The texts are fixed English, not `labels`.

The line is a separator row with the compact marker's rules. Its dot reads `--warning` for a model change and
`--success` for an effort change, each with a `--primary` fallback. With `showMessageTime` the line shows the time
of the message below it. A message with no line keeps its DOM. Off by default.

A live send shows no line until the app gives the message its pair. An app that reloads the stored thread after
each turn shows the line after the reload.

### Remote turn notice

`RemoteTurnNotice` is the notice for a turn that runs elsewhere, with a Stop button. The app renders
it above the thread. `label` is its text. A string `startedAt` adds " Started <time>." after it.
`placement` is `"box"` (default) or `"strip"`. `onStop` runs when Stop is pressed.

```tsx
<RemoteTurnNotice label="The agent is working on a reply…" startedAt={remoteTurn.startedAt} onStop={onStop} />
```

### Restoring a stored session

`transcriptToThreadMessages` maps the transcript the app's server returns (`TranscriptMessage[]`
from `@shadowsongs-hub/chat`) to the thread's import format. The item does not fetch the
transcript, so the app's own endpoint does that.

```tsx
const messages = await loadTranscript(); // the app's fetch, typed TranscriptMessage[]
runtime.thread.import(ExportedMessageRepository.fromArray(transcriptToThreadMessages(messages)));
```

A `TranscriptMessage` may carry `createdAt`, its ISO 8601 UTC time, or `null` when the server has none.
With `showMessageTime` the thread shows that time. Without `createdAt` a restored message shows the
time it was imported, so a server that has the time should send it. `null` shows no time.

A user row may carry `attachments`, its stored images: `{ url, name, contentType? }[]`. The app serves
each image at `url`, and the thread shows it as a link. The package only renders the URL. Without the
key, or with an empty list, the message has no images.

### Follow a running turn

`createFollowStream` re-attaches to a turn that is still running. It GETs the follow URL, replays the
reply so far, then streams the live lines. It never POSTs. It reads the NDJSON with the POST run's reader,
so queued events and the session are handled the same way.

```tsx
const follow = createFollowStream({
  endpoint: () => "/api/chat/stream",
  session, // the same store as the adapter's
  onUnavailable: (reason) => {}, // "ended" when the turn is over (409), "failed" otherwise
  signal: unmountSignal, // optional: ends the follow when the view unmounts. The turn keeps running.
});

runtime.thread.reset(messagesWithTheRunningQuestion);
void runtime.thread.resumeRun({ parentId: lastMessageId, stream: follow });
```

### Helpers

- `DRAFT_STORAGE_PREFIX`: the `localStorage` key prefix of a draft. The chat key follows it.
- `defaultDraftKey(location)`: the default chat key, the page path and query.
- `readDraft(key)` and `writeDraft(key, text)`: read and save the unsent text of a chat key. Storage that cannot be read reads as no draft.
- `pruneDrafts()`: removes drafts older than 30 days. `Thread` calls it on mount.
- `INLINE_CODE_WRAP_CLASS_NAME`: the class that wraps long inline code in an assistant message. A custom message root that replaces the chat classes adds it, as the built-in message does.
- `formatMessageTime(time, now)` and `formatFullMessageTime(time)`: the time text that `showMessageTime` shows, and its full form for a tooltip.

## Display adjustments

These props change how the thread looks or reads, not what it does. Left out, each keeps its default.

- `placeholder`: the composer's placeholder. Default `"Message…"`. `placeholder="Ask about the ticket"`
- `emptyText`: the text shown until the first message. Default `"Send a message to start."`. It is not drawn while restoring or while `startingTurn` shows.
- `composerLabel`: a visible label above the input. It is also the input's accessible name. Without it the input is named "Message".
- `speakers`: the labelled layout. `speakers={{ user: "You", assistant: "Agent" }}` names each message's speaker in its header. A reply is a bordered card, and the `toolsByName` tools draw below it, except the `toolsInCard` tools, which draw inside the card. A tool with a registered tool UI (for example via `useAssistantToolUI`) draws once, inside the card at its part position. Send and Stop are text buttons. The slots still render.
- `showMessageTime`: shows the time of each message. The time is `metadata.custom.time` when the message has it, else the message's own `createdAt` (its send or import time). A running reply shows no time. Off by default.
- `labels`: the texts of Send, Stop, Stopping, the helper line and the queue (`queue`, `queueHint`, `queuePlaceholder`, `queuedOne`, `queuedMany`, `queuedTag`, `edit`, `remove`) and of the attachments (`attach`, `removeAttachment`, `attachmentType`, `attachmentSize`, `attachmentCount`, `attachmentNeedsText`, `attachmentQueue`). `labels={{ send: "Ask" }}`. The type is `ThreadLabels`.
- `messageQueue`: lets the user send while a reply runs. `messageQueue` (or `true`) keeps the queue in memory. `messageQueue={{ items, onAdd, onEdit, onRemove, onFlush }}` gives the queue to the app, which owns the items. While a run holds it on, the composer shows Stop and Queue, the queued messages above the input with Edit and Remove, and Shift+Enter queues. When the reply ends on its own, the queued texts send as one user message, joined by a line break. Stop and Esc put them back in the composer, before the typed text, and call `onFlush`. `onFlush` should settle fast. This is not `queuedPosition`, which shows a wait for a server slot. The types are `ChatMessageQueue` and `ChatQueuedMessage`.
- `density`: `"comfortable"` (default) or `"compact"`, which tightens the spacing of the viewport and the composer. `density="compact"`
- `emptyTemplate`: a text that replaces the empty state's icon and text until the first message. It is not drawn while restoring or while `startingTurn` shows.
- `markdownClassName`: the class of the assistant markdown root. It replaces `prose prose-sm dark:prose-invert chat-markdown max-w-none`, so include `chat-markdown` to keep the chat styles. `markdownClassName="markdown prose prose-sm chat-markdown max-w-none"`

## Chat turn contract

The app's server must stream `ChatEvent` NDJSON (see the `ChatEvent` type in `@shadowsongs-hub/chat`), one JSON
object per line, starting with `meta` and ending with `done` or `error`. A server that limits
concurrent runs may send `queued` events (`position` 1 is next) before `meta`. The adapter reports
them to the optional `onQueued(position)` callback, and calls `onQueued(null)` when the run starts
or ends while it waits.

The stream may also carry `compact` (`trigger` is `auto`, `manual` or `idle`), sent when the session is compacted.
The thread draws a marker for it, see [Compact marker](#compact-marker). A package older than 0.10 ignores the
event. 0.10 and 0.11 draw an `idle` event with the manual text. The `idle` text needs 0.12.0 or later.

The stream may also carry `action` (an action that waits for the user's apply or deny, with `id`, `name`
and `summary`) and `action_result` (`id`, and `decision` "apply" or "deny"). The adapter accepts both, and
the thread draws no row for them. The app shows the pending action from the turn state, and posts the
decision to the contract's action route.

The adapter POSTs the message to the app's `endpoint`, and `createFollowStream` GETs a follow URL. The
adapter does not call the chat turn contract routes yet.

When the last user message has images (from `createImageAttachmentAdapter`), the adapter POSTs
`multipart/form-data` instead of JSON. The body's fields come first, in the body's order: strings as they
are, numbers and booleans as text, other values as JSON, and `null` skipped. Then each image is an
`attachments` part, named by its file, in the message's order. The adapter sets no `content-type`, so
the browser sets the boundary. The app's `body` must return an object for this, or the reply says so and
no request is made. With no images the request is the JSON request as before. The contract's `sendTurn`
accepts this multipart body from contract 1.4.0, with the byte limits in
[packages/chat-contract/README.md](https://github.com/shadowsongs-hub/ui/blob/main/packages/chat-contract/README.md).

The chat turn contract (`@shadowsongs-hub/chat-contract`) is the contract a chat backend serves. It
defines these routes, relative to the backend's base URL:

- `/chats`
- `/chats/{chatId}`
- `/chats/{chatId}/turns`
- `/chats/{chatId}/turns/{turnId}`
- `/chats/{chatId}/turns/{turnId}/stream`
- `/chats/{chatId}/turns/{turnId}/stop`
- `/chats/{chatId}/turns/{turnId}/retry`
- `/chats/{chatId}/turns/{turnId}/actions/{actionId}`

`info.version` in the schema is the schema version, now `1.8.0`. A breaking change bumps the major version.
`1.8.0` adds the optional `inputText` on `tool`, and the optional `inputText`, `resultText` and `resultChars` on `tool_result`: short, already-redacted previews of the tool call and its result. A backend that never sends them stays valid.
`1.7.0` adds the optional `commitSha` on `done`. A backend that never sends it stays valid.
`1.6.0` adds the `idle` compact trigger. A backend that never sends it stays valid.
`1.5.0` adds the `compact` event. A backend that sends no `compact` event stays valid.
Adding an optional field or a new error code is a minor change. `ChatState` takes an optional `total`
with `model`, `costUsd` and the optional `effort` and `tokens`, the same fields as the package's `ChatTotal`.
A backend that sends no `total` stays valid. An unknown key in `total` fails conformance.

- Schema: [chat-turn.openapi.json](https://github.com/shadowsongs-hub/ui/blob/main/packages/chat-contract/chat-turn.openapi.json)
- Conformance guide: [packages/chat-contract/README.md](https://github.com/shadowsongs-hub/ui/blob/main/packages/chat-contract/README.md)

### Conformance runner

A backend runs the chat turn contract from the package:

```bash
npx -y -p @shadowsongs-hub/chat-contract@0.19.0 chat-conformance --url http://localhost:8000/api/chat-turns # x-release-please-version
```

The package exports two paths:

- `@shadowsongs-hub/chat-contract/conformance`: `runConformance`, for a TypeScript test.
- `@shadowsongs-hub/chat-contract/chat-turn.openapi.json`: the schema file.

The full guide to the checks is in [packages/chat-contract/README.md](https://github.com/shadowsongs-hub/ui/blob/main/packages/chat-contract/README.md).

## Common source

The package is the common source for every app that uses the chat. Do not copy its files into an app.
An app keeps its own behaviour in its wrapper. A new chat feature is proposed as a change to this repo first.

## Adopting the package

Install the package with `pnpm add`. The shadcn registry item is retired, so `shadcn add` no longer works for the chat.
An app with an installed copy of the old item keeps it working until the app moves to the package.
