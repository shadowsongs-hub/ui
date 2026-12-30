import type { ThreadMessageLike } from "@assistant-ui/react";
import { transcriptToThreadMessages, type ChatEvent, type TranscriptMessage } from "@shadowsongs-hub/chat";

/** The events of the scripted reply, in order: markdown text, two tool calls, then the end. */
const SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  ...[
    "I read the note and found two things.\n\n",
    "- The intro is **too long**.\n",
    "- The `Edit` step needs a path.\n\n",
    "```ts\n",
    "const shortIntro = true;\n",
    "```\n\n",
  ].map((text): ChatEvent => ({ type: "text", text })),
  { type: "tool", id: "t1", name: "Read", path: "Playground/Notes.md" },
  { type: "tool_result", id: "t1", isError: false },
  { type: "tool", id: "t2", name: "Edit", path: "Playground/Notes.md" },
  { type: "tool_result", id: "t2", isError: true },
  { type: "text", text: "The edit failed, so the note is unchanged." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/** A reply with a `Propose` tool call, for the labelled thread's tool card. */
export const PROPOSE_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "text", text: "I can propose a new title for the note.\n\n" },
  { type: "tool", id: "p1", name: "Propose", path: "Playground/Notes.md" },
  { type: "tool_result", id: "p1", isError: false },
  { type: "text", text: "The proposal waits for your review." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/**
 * A short reply for the message queue. Its text parts arrive a second apart, so a user can queue
 * messages while it streams.
 */
export const QUEUE_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "text", text: "I will check the table of contents first.\n\n" },
  { type: "text", text: "Then I will read the intro.\n\n" },
  { type: "text", text: "The reply ends here." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/**
 * The reply after an automatic compaction, for the "Compact" loader. The compact event comes first,
 * then the next reply (the board cp6).
 */
export const COMPACT_AUTO_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "compact", trigger: "auto" },
  { type: "text", text: "The first open feature is the export. I will start its plan." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/**
 * The reply after a compaction the user asked for, for the "Compact by hand" loader. The compact
 * event comes first, then the next reply (the board cp5).
 */
export const COMPACT_MANUAL_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "compact", trigger: "manual" },
  { type: "text", text: "The first open feature is the export. I will start its plan." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/**
 * The reply after the backend compacted an idle chat before its cache expired, for the "Idle
 * compact" loader. The compact event comes first, then the next reply.
 */
export const COMPACT_IDLE_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "compact", trigger: "idle" },
  { type: "text", text: "The first open feature is the export. I will start its plan." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/** The earlier turns the "Compact" loaders import as a transcript. The board texts are not in the repo. */
export const COMPACT_EARLIER_TURNS: TranscriptMessage[] = [
  { role: "user", text: "What is in the epic?", createdAt: "2026-11-12T13:55:00.000Z" },
  {
    role: "assistant",
    parts: [{ type: "text", text: "The epic has three features: search, export and offline mode." }],
    createdAt: "2026-11-12T13:55:20.000Z",
  },
  { role: "user", text: "Which one first?", createdAt: "2026-11-12T13:56:00.000Z" },
  {
    role: "assistant",
    parts: [{ type: "text", text: "Export first, since search already has a plan." }],
    createdAt: "2026-11-12T13:56:15.000Z",
  },
];

/**
 * Four operator turns with replies. Their pairs are in MODEL_CHANGE_PAIRS, by
 * operator turn: a model change, an effort-only change, and an unchanged turn.
 */
const MODEL_CHANGE_TURNS: TranscriptMessage[] = [
  { role: "user", text: "Summarise the epic.", createdAt: "2026-11-12T13:40:00.000Z" },
  {
    role: "assistant",
    parts: [{ type: "text", text: "The epic has three features: search, export and offline mode." }],
    createdAt: "2026-11-12T13:40:20.000Z",
  },
  { role: "user", text: "Draft the export plan.", createdAt: "2026-11-12T13:42:00.000Z" },
  {
    role: "assistant",
    parts: [{ type: "text", text: "Here is a first draft of the export plan." }],
    createdAt: "2026-11-12T13:42:20.000Z",
  },
  { role: "user", text: "Make it more concrete.", createdAt: "2026-11-12T13:44:00.000Z" },
  {
    role: "assistant",
    parts: [{ type: "text", text: "Added the endpoints and the schema." }],
    createdAt: "2026-11-12T13:44:20.000Z",
  },
  { role: "user", text: "Is the plan ready?", createdAt: "2026-11-12T13:46:00.000Z" },
  {
    role: "assistant",
    parts: [{ type: "text", text: "Yes, the plan is ready for review." }],
    createdAt: "2026-11-12T13:46:20.000Z",
  },
];

/** The model and effort stamped on each operator turn of MODEL_CHANGE_TURNS, in order (D7). */
const MODEL_CHANGE_PAIRS: readonly { readonly model: string; readonly effort: string }[] = [
  { model: "sonnet", effort: "medium" },
  { model: "opus", effort: "medium" },
  { model: "opus", effort: "high" },
  { model: "opus", effort: "high" },
];

/** The model change fixture as thread messages, each operator row stamped with its model and effort. */
export function modelChangeMessages(): ThreadMessageLike[] {
  let turn = 0;
  return transcriptToThreadMessages(MODEL_CHANGE_TURNS).map((message) => {
    if (message.role !== "user") return message;
    const pair = MODEL_CHANGE_PAIRS[turn];
    turn += 1;
    if (pair === undefined) return message;
    return { ...message, metadata: { ...message.metadata, custom: { ...message.metadata?.custom, ...pair } } };
  });
}

/** The replay of a running turn that a re-attached thread picks up through the follow GET. */
export const FOLLOW_SCRIPT: ChatEvent[] = [
  { type: "text", text: "Picked up the running reply after the reload." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/**
 * A reply whose named tool call carries its list as input, for the items panel's named-tool mode.
 * Each item has a status, and a note on some.
 */
export const ITEMS_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "text", text: "I listed the features in scope.\n\n" },
  {
    type: "tool",
    id: "s1",
    name: "Scope",
    input: {
      items: [
        { title: "Full-text search", status: "in_scope", note: "Titles first, then bodies" },
        { title: "Export to PDF", status: "deferred" },
        { title: "Offline mode", status: "out_of_scope", note: "Needs a sync layer" },
      ],
    },
  },
  { type: "tool_result", id: "s1", isError: false },
  { type: "text", text: "The list is in the panel." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/**
 * A reply whose `Discussed` call carries five items for the side panel. Three are in scope,
 * one is open and one is out of scope.
 */
export const DISCUSSED_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "text", text: "I listed what we discussed.\n\n" },
  {
    type: "tool",
    id: "d1",
    name: "Discussed",
    input: {
      items: [
        { title: "Move Project A to the native tracker", status: "in_scope" },
        { title: "Move Project B to the native tracker", status: "in_scope" },
        { title: "Move Project C and map its feature modules to epics", status: "in_scope", note: "Last: 3 open feature modules to map" },
        { title: "Keep legacy tracker read-only after each move", status: "open", note: "How long: not decided" },
        { title: "Shut down the legacy tracker server", status: "out_of_scope", note: "Not until every board is migrated" },
      ],
    },
  },
  { type: "tool_result", id: "d1", isError: false },
  { type: "text", text: "The list is in the panel." },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/** A reply with a Claude Code TodoWrite call, for the items panel's TodoWrite mode. */
export const TODO_SCRIPT: ChatEvent[] = [
  { type: "meta", model: "claude-scripted" },
  { type: "text", text: "I updated the todo list.\n\n" },
  {
    type: "tool",
    id: "w1",
    name: "TodoWrite",
    input: {
      todos: [
        { content: "Draft the outline", status: "completed", activeForm: "Drafting the outline" },
        { content: "Write the intro", status: "in_progress", activeForm: "Writing the intro" },
        { content: "Review the draft", status: "pending", activeForm: "Reviewing the draft" },
      ],
    },
  },
  { type: "tool_result", id: "w1", isError: false },
  { type: "done", sessionId: "playground-session", result: "", isError: false },
];

/**
 * A fake `fetch` for the chat. It ignores the request and streams `script` as NDJSON, one event
 * per `delayMs`. A GET (the follow stream of a running turn) streams FOLLOW_SCRIPT instead.
 * Aborting the request stops the stream.
 */
export function scriptedFetch(delayMs = 150, script: ChatEvent[] = SCRIPT): typeof fetch {
  return (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const encoder = new TextEncoder();
    const signal = init?.signal;
    const events = init?.method === "GET" ? FOLLOW_SCRIPT : script;
    let next = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const emit = () => {
          if (next === events.length) {
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(`${JSON.stringify(events[next])}\n`));
          next++;
          timer = setTimeout(emit, delayMs);
        };
        signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            try {
              controller.error(new DOMException("Aborted", "AbortError"));
            } catch {
              // The stream already closed.
            }
          },
          { once: true },
        );
        emit();
      },
      cancel() {
        clearTimeout(timer);
      },
    });

    return new Response(stream, {
      status: 200,
      headers: { "content-type": "application/x-ndjson" },
    });
  }) as typeof fetch;
}

/**
 * One reply with the board's expandable tool rows: a done Bash call, a done non-Bash call with
 * args, a running Bash call, a Bash call with JSON output, a failed Bash call, a 24-line output and
 * a call with no detail, which stays a single line.
 */
export function expandableRowMessages(): ThreadMessageLike[] {
  const lines = Array.from({ length: 24 }, (_, index) => `line ${index + 1}: ok`).join("\n");
  return [
    {
      role: "assistant",
      content: [
        { type: "text", text: "Here is the check, step by step." },
        { type: "tool-call", toolCallId: "e1", toolName: "Bash", args: { inputText: "pnpm -C frontend run lint" }, result: "Checked 42 files." },
        { type: "tool-call", toolCallId: "e2", toolName: "Read", args: { inputText: '{"path":"src/a.py","start_line":2}' }, result: "done" },
        { type: "tool-call", toolCallId: "e3", toolName: "Bash", args: { inputText: "pnpm -C frontend run test" } },
        { type: "tool-call", toolCallId: "e4", toolName: "Bash", args: { inputText: "gh api repos/shadowsongs-hub/ui/pulls" }, result: '[{"number": 12, "title": "feat: rows"}]' },
        { type: "tool-call", toolCallId: "e5", toolName: "Bash", args: { inputText: "pnpm build" }, result: "pnpm: command not found", isError: true },
        { type: "tool-call", toolCallId: "e6", toolName: "Bash", args: { inputText: "pnpm -r test" }, result: lines },
        { type: "tool-call", toolCallId: "e7", toolName: "Read", args: { path: "notes/a.md" }, result: "done" },
        { type: "text", text: "Done." },
      ] as ThreadMessageLike["content"],
    },
  ];
}

/**
 * The seeded reply for the Group tools toggle: a finished run (three agy reads with a path and a
 * line range, one search), a text break, and a running run (four done calls and a running
 * `run_command` with a `CommandLine`).
 */
export function groupToolsMessages(): ThreadMessageLike[] {
  return [
    {
      role: "assistant",
      content: [
        { type: "text", text: "Here is the check, step by step." },
        {
          type: "tool-call",
          toolCallId: "gt1",
          toolName: "read_file",
          args: { input: { AbsolutePath: "/r/App/Coding/ModelEffortSheet.swift", StartLine: 1, EndLine: 172 } },
          result: "done",
        },
        {
          type: "tool-call",
          toolCallId: "gt2",
          toolName: "read_file",
          args: { input: { AbsolutePath: "/r/App/Coding/ConversationView.swift", StartLine: 12, EndLine: 88 } },
          result: "done",
        },
        {
          type: "tool-call",
          toolCallId: "gt3",
          toolName: "read_file",
          args: { input: { AbsolutePath: "/r/App/Coding/ChatComposer.swift", StartLine: 3, EndLine: 41 } },
          result: "done",
        },
        {
          type: "tool-call",
          toolCallId: "gt4",
          toolName: "mcp_x_batch_search",
          args: { input: { query: "tool group" } },
          result: "done",
        },
        { type: "text", text: "I found the group card and will run the checks." },
        {
          type: "tool-call",
          toolCallId: "gt5",
          toolName: "read_file",
          args: { input: { AbsolutePath: "/r/App/Coding/ToolGroupView.swift", StartLine: 1, EndLine: 60 } },
          result: "done",
        },
        {
          type: "tool-call",
          toolCallId: "gt6",
          toolName: "edit_file",
          args: { input: { TargetFile: "/r/App/Coding/ToolGroupView.swift" } },
          result: "done",
        },
        {
          type: "tool-call",
          toolCallId: "gt7",
          toolName: "grep_search",
          args: { input: { pattern: "count-first" } },
          result: "done",
        },
        {
          type: "tool-call",
          toolCallId: "gt8",
          toolName: "Bash",
          args: { inputText: "pnpm -C packages/chat run lint" },
          result: "ok",
        },
        {
          type: "tool-call",
          toolCallId: "gt9",
          toolName: "run_command",
          args: { input: { CommandLine: "pnpm -C packages/chat run typecheck" } },
        },
      ] as ThreadMessageLike["content"],
    },
  ];
}
