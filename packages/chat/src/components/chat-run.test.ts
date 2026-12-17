import type { ChatModelRunResult, ThreadAssistantMessagePart } from "@assistant-ui/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ChatAdapterConfig,
  createChatAdapter,
  createFollowStream,
  readActionError,
  transcriptToThreadMessages,
} from "./chat-run";

interface Yielded {
  content: ThreadAssistantMessagePart[];
}

/** One NDJSON line per event, encoded as UTF-8. */
function ndjson(...events: object[]): Uint8Array {
  return new TextEncoder().encode(events.map((event) => `${JSON.stringify(event)}\n`).join(""));
}

/** A response whose body yields the given chunks, then closes. */
function streamResponse(chunks: Uint8Array[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

/** A fake fetch that returns the response from `makeResponse` and records each call. */
function fakeFetch(makeResponse: () => Response) {
  const calls: [string, RequestInit | undefined][] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    return makeResponse();
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

function config(overrides: Partial<ChatAdapterConfig> = {}): ChatAdapterConfig {
  return {
    endpoint: () => "/api/chat",
    body: (request) => request,
    session: { load: () => null, save: () => {} },
    ...overrides,
  };
}

function options(text = " hi ", signal = new AbortController().signal) {
  return {
    messages: [{ id: "msg-1", role: "user", content: [{ type: "text", text }] }],
    abortSignal: signal,
  } as never;
}

/** Runs one message and collects every yielded state of the assistant message. */
async function collect(adapterConfig: ChatAdapterConfig, signal?: AbortSignal) {
  const adapter = createChatAdapter(adapterConfig);
  const run = adapter.run(options(" hi ", signal)) as AsyncGenerator<Yielded>;
  const yielded: Yielded[] = [];
  for await (const state of run) yielded.push(state);
  return yielded;
}

/** The last state of the assistant message. */
function last(yielded: Yielded[]): ThreadAssistantMessagePart[] {
  return yielded.at(-1)?.content ?? [];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createChatAdapter request", () => {
  it("POSTs the trimmed last user message, the loaded session and the abort signal", async () => {
    const { fetch, calls } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: "s-2", result: "", isError: false })]),
    );
    const controller = new AbortController();
    await collect(
      config({ fetch, session: { load: () => "s-1", save: () => {} } }),
      controller.signal,
    );

    const [url, init] = calls[0] ?? [];
    expect(url).toBe("/api/chat");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(String(init?.body))).toEqual({
      message: "hi",
      messageId: "msg-1",
      sessionId: "s-1",
    });
    expect(init?.signal).toBe(controller.signal);
  });

  it("builds the body with the caller's body function", async () => {
    const { fetch, calls } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: "s", result: "", isError: false })]),
    );
    await collect(
      config({
        fetch,
        endpoint: () => "/api/ask",
        body: (request) => ({ prompt: request.message, resume: request.sessionId }),
      }),
    );
    expect(calls[0]?.[0]).toBe("/api/ask");
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({
      prompt: "hi",
      resume: null,
    });
  });

  it("uses the global fetch when none is passed", async () => {
    const { fetch, calls } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: "s", result: "", isError: false })]),
    );
    vi.stubGlobal("fetch", fetch);
    await collect(config());
    expect(calls).toHaveLength(1);
  });
});

describe("createChatAdapter streaming", () => {
  it("merges text deltas into one text part", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "text", text: "Hel" },
          { type: "text", text: "lo" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    expect(last(await collect(config({ fetch })))).toEqual([{ type: "text", text: "Hello" }]);
  });

  it("joins a line and a UTF-8 character that are split across chunks", async () => {
    const bytes = ndjson({ type: "text", text: "é日" });
    // C3 A9 is "é". Cutting after the lead byte splits the character.
    const cut = bytes.indexOf(0xc3) + 1;
    const { fetch } = fakeFetch(() =>
      streamResponse([bytes.slice(0, cut), bytes.slice(cut, cut + 5), bytes.slice(cut + 5)]),
    );
    expect(last(await collect(config({ fetch })))).toEqual([{ type: "text", text: "é日" }]);
  });

  it("reports the model from the meta event", async () => {
    const onModel = vi.fn();
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "meta", model: "claude-test-1" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    await collect(config({ fetch, onModel }));
    expect(onModel).toHaveBeenCalledWith("claude-test-1");
  });

  it("shows a tool as running until its tool_result, then as done or failed", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Read", path: "a.md" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "tool", id: "t2", name: "Edit" },
          { type: "tool_result", id: "t2", isError: true },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(yielded[0]?.content).toEqual([
      expect.objectContaining({ toolCallId: "t1", toolName: "Read", args: { path: "a.md" } }),
    ]);
    expect(yielded[0]?.content[0]).not.toHaveProperty("result");
    expect(last(yielded)).toEqual([
      expect.objectContaining({ toolCallId: "t1", result: "done", isError: false }),
      expect.objectContaining({ toolCallId: "t2", result: "done", isError: true }),
    ]);
  });

  it("runs a stream with action events and draws no part for them", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "meta", model: "m" },
          { type: "text", text: "Writing." },
          { type: "tool", id: "t1", name: "Write", path: "a.md" },
          { type: "action", id: "a1", name: "Apply", summary: "Write the file" },
          { type: "action_result", id: "a1", decision: "apply" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(last(yielded)).toEqual([
      { type: "text", text: "Writing." },
      expect.objectContaining({ toolCallId: "t1", result: "done", isError: false }),
    ]);
  });

  it("saves the session from done", async () => {
    const save = vi.fn();
    const { fetch } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: "s-9", result: "", isError: false })]),
    );
    await collect(config({ fetch, session: { load: () => null, save } }));
    expect(save).toHaveBeenCalledWith("s-9");
  });

  it("settles a tool with no result as done when the run finishes", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Read" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    expect(last(await collect(config({ fetch })))).toEqual([
      expect.objectContaining({ toolCallId: "t1", result: "done", isError: false }),
    ]);
  });

  it("appends the result of a failed done event", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson({ type: "done", sessionId: "s", result: "Out of credits", isError: true }),
      ]),
    );
    expect(last(await collect(config({ fetch })))).toEqual([
      { type: "text", text: "Out of credits" },
    ]);
  });

  it("falls back to a fixed message when a failed done event has no result", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: "s", result: "", isError: true })]),
    );
    expect(last(await collect(config({ fetch })))).toEqual([
      { type: "text", text: "The run ended with an error." },
    ]);
  });

  it("appends the error message and fails the open tools", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Read" },
          { type: "error", message: "Boom", code: "timeout" },
        ),
      ]),
    );
    expect(last(await collect(config({ fetch })))).toEqual([
      expect.objectContaining({ toolCallId: "t1", result: "done", isError: true }),
      { type: "text", text: "Boom" },
    ]);
  });

  it("forgets the session on session_not_found", async () => {
    const save = vi.fn();
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson({ type: "error", message: "Session expired", code: "session_not_found" }),
      ]),
    );
    await collect(config({ fetch, session: { load: () => "s-1", save } }));
    expect(save).toHaveBeenCalledWith(null);
  });

  it("fails the open tools, rethrows, and ends the run when aborted", async () => {
    const controller = new AbortController();
    const onRunEnded = vi.fn();
    const { fetch } = fakeFetch(() => {
      const stream = new ReadableStream<Uint8Array>({
        start(streamController) {
          streamController.enqueue(ndjson({ type: "tool", id: "t1", name: "Read" }));
          controller.signal.addEventListener("abort", () =>
            streamController.error(new DOMException("Aborted", "AbortError")),
          );
        },
      });
      return new Response(stream, { status: 200 });
    });

    const run = createChatAdapter(config({ fetch, onRunEnded })).run(
      options(" hi ", controller.signal),
    ) as AsyncGenerator<Yielded>;

    const first = await run.next();
    expect(first.value?.content[0]).not.toHaveProperty("result");

    const settling = run.next();
    controller.abort();
    expect(last([(await settling).value as Yielded])).toEqual([
      expect.objectContaining({ toolCallId: "t1", result: "done", isError: true }),
    ]);

    await expect(run.next()).rejects.toThrow("Aborted");
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("yields the server error text for a non-OK response", async () => {
    const { fetch } = fakeFetch(
      () => new Response(JSON.stringify({ error: "Chat is disabled" }), { status: 403 }),
    );
    expect(last(await collect(config({ fetch })))).toEqual([
      { type: "text", text: "Chat is disabled" },
    ]);
  });

  it("yields the HTTP status when a non-OK response is not JSON", async () => {
    const { fetch } = fakeFetch(() => new Response("<html>", { status: 502 }));
    expect(last(await collect(config({ fetch })))).toEqual([
      { type: "text", text: "The chat could not start (HTTP 502)." },
    ]);
  });

  it("yields the server error text for a non-OK response and ends the run once", async () => {
    const onRunEnded = vi.fn();
    const { fetch } = fakeFetch(
      () => new Response(JSON.stringify({ error: "Chat is disabled" }), { status: 403 }),
    );
    expect(last(await collect(config({ fetch, onRunEnded })))).toEqual([
      { type: "text", text: "Chat is disabled" },
    ]);
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("yields the HTTP status and ends the run once when a response has no body", async () => {
    const onRunEnded = vi.fn();
    const { fetch } = fakeFetch(() => new Response(null, { status: 204 }));
    expect(last(await collect(config({ fetch, onRunEnded })))).toEqual([
      { type: "text", text: "The chat could not start (HTTP 204)." },
    ]);
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("rethrows a failed request and ends the run once", async () => {
    const onRunEnded = vi.fn();
    const fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof globalThis.fetch;
    await expect(collect(config({ fetch, onRunEnded }))).rejects.toThrow("Failed to fetch");
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("ends the run once after a successful response", async () => {
    const onRunEnded = vi.fn();
    const { fetch } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: "s", result: "", isError: false })]),
    );
    await collect(config({ fetch, onRunEnded }));
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });
});

const TODO_INPUT = { items: [{ title: "Search", status: "in_scope" }] };

describe("tool input on the thread part", () => {
  it("TC1: a live tool event with input puts it on args.input", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Scope", input: TODO_INPUT },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(yielded[0]?.content[0]).toEqual(
      expect.objectContaining({ toolName: "Scope", args: { input: TODO_INPUT } }),
    );
  });

  it("TC2: a follow stream tool event with input puts it on args.input", async () => {
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: vi.fn(async () =>
        streamResponse([
          ndjson(
            { type: "tool", id: "t1", name: "Scope", input: TODO_INPUT },
            { type: "done", sessionId: "s", result: "", isError: false },
          ),
        ]),
      ) as unknown as typeof globalThis.fetch,
      onUnavailable: vi.fn(),
    });
    const seen = await drain(follow);

    expect(seen[0]?.content?.[0]).toEqual(
      expect.objectContaining({ toolName: "Scope", args: { input: TODO_INPUT } }),
    );
  });

  it("TC3: a transcript tool part with input imports args.input and a done result", () => {
    const [message] = transcriptToThreadMessages([
      {
        role: "assistant",
        parts: [{ type: "tool", id: "t1", name: "Scope", isError: false, input: TODO_INPUT }],
      },
    ]);

    expect(message?.content).toEqual([
      expect.objectContaining({
        toolCallId: "t1",
        args: { input: TODO_INPUT },
        result: "done",
        isError: false,
      }),
    ]);
  });

  it("TC4: a tool event with path and input keeps both on args", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Write", path: "a.md", input: { content: "x" } },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(yielded[0]?.content[0]).toEqual(
      expect.objectContaining({ args: { path: "a.md", input: { content: "x" } } }),
    );
  });

  it("TC5: a tool event without input keeps args as before, with no input key", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Read", path: "a.md" },
          { type: "tool", id: "t2", name: "Read" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));
    const parts = last(yielded);

    expect(parts[0]).toEqual(expect.objectContaining({ args: { path: "a.md" } }));
    expect(parts[1]).toEqual(expect.objectContaining({ args: {} }));
    expect(parts[0]).not.toHaveProperty("args.input");
    expect(parts[1]).not.toHaveProperty("args.input");
  });
});

const CARD = { title: "Idea filed", id: "PROJ-1" };

describe("tool card on the thread part", () => {
  it("TC1: a live tool event with card puts it on args.card", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "File", card: CARD },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(yielded[0]?.content[0]).toEqual(
      expect.objectContaining({ toolName: "File", args: { card: CARD } }),
    );
  });

  it("TC2: a follow stream tool event with card puts it on args.card", async () => {
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: vi.fn(async () =>
        streamResponse([
          ndjson(
            { type: "tool", id: "t1", name: "File", card: CARD },
            { type: "done", sessionId: "s", result: "", isError: false },
          ),
        ]),
      ) as unknown as typeof globalThis.fetch,
      onUnavailable: vi.fn(),
    });
    const seen = await drain(follow);

    expect(seen[0]?.content?.[0]).toEqual(
      expect.objectContaining({ toolName: "File", args: { card: CARD } }),
    );
  });

  it("TC3: a transcript tool part with card imports args.card and a done result", () => {
    const [message] = transcriptToThreadMessages([
      {
        role: "assistant",
        parts: [{ type: "tool", id: "t1", name: "File", isError: false, card: CARD }],
      },
    ]);

    expect(message?.content).toEqual([
      expect.objectContaining({
        toolCallId: "t1",
        args: { card: CARD },
        result: "done",
        isError: false,
      }),
    ]);
  });

  it("TC4: a tool event with path, input and card keeps all three on args", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Write", path: "a.md", input: { content: "x" }, card: CARD },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(yielded[0]?.content[0]).toEqual(
      expect.objectContaining({
        args: { path: "a.md", input: { content: "x" }, card: CARD },
      }),
    );
  });

  it("TC5: a tool event without card keeps args as before, with no card key", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "tool", id: "t1", name: "Read", path: "a.md" },
          { type: "tool", id: "t2", name: "Read" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));
    const parts = last(yielded);

    expect(parts[0]).toEqual(expect.objectContaining({ args: { path: "a.md" } }));
    expect(parts[1]).toEqual(expect.objectContaining({ args: {} }));
    expect(parts[0]).not.toHaveProperty("args.card");
    expect(parts[1]).not.toHaveProperty("args.card");
  });
});

describe("transcriptToThreadMessages", () => {
  it("maps a user message and an assistant message with tool and text parts", () => {
    const messages = transcriptToThreadMessages([
      { role: "user", text: "EDIT note" },
      {
        role: "assistant",
        parts: [
          { type: "tool", id: "t1", name: "Edit", path: "Sources/a.md", isError: false },
          { type: "text", text: "Edited the note." },
          { type: "tool", id: "t2", name: "Read", isError: true },
        ],
      },
    ]);

    expect(messages).toEqual([
      { role: "user", content: [{ type: "text", text: "EDIT note" }] },
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "t1",
            toolName: "Edit",
            args: { path: "Sources/a.md" },
            argsText: '{"path":"Sources/a.md"}',
            result: "done",
            isError: false,
          },
          { type: "text", text: "Edited the note." },
          {
            type: "tool-call",
            toolCallId: "t2",
            toolName: "Read",
            args: {},
            argsText: "{}",
            result: "done",
            isError: true,
          },
        ],
      },
    ]);
  });

  it("maps an empty transcript to an empty array", () => {
    expect(transcriptToThreadMessages([])).toEqual([]);
  });

  it("sets no metadata when createdAt is absent (today's output)", () => {
    const [user, assistant] = transcriptToThreadMessages([
      { role: "user", text: "hi" },
      { role: "assistant", parts: [{ type: "text", text: "yo" }] },
    ]);
    expect(user).not.toHaveProperty("metadata");
    expect(assistant).not.toHaveProperty("metadata");
    expect(user).toEqual({ role: "user", content: [{ type: "text", text: "hi" }] });
  });

  it("maps an ISO createdAt to metadata.custom.time on both roles", () => {
    const time = "2026-10-28T14:05:00.000Z";
    const [user, assistant] = transcriptToThreadMessages([
      { role: "user", text: "hi", createdAt: time },
      { role: "assistant", parts: [{ type: "text", text: "yo" }], createdAt: time },
    ]);
    expect(user).toMatchObject({ metadata: { custom: { time } } });
    expect(assistant).toMatchObject({ metadata: { custom: { time } } });
  });

  it("maps a null createdAt to a null metadata.custom.time", () => {
    const [user] = transcriptToThreadMessages([{ role: "user", text: "hi", createdAt: null }]);
    expect(user).toMatchObject({ metadata: { custom: { time: null } } });
  });
});

describe("createChatAdapter while the run waits for a slot", () => {
  it("reports each queued position, then clears it when the run starts", async () => {
    const calls: (number | null)[] = [];
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "queued", position: 2 },
          { type: "queued", position: 1 },
          { type: "meta", model: "claude" },
          { type: "text", text: "Hello" },
          { type: "done", sessionId: "s", result: "Hello", isError: false },
        ),
      ]),
    );
    await collect(config({ fetch, onQueued: (position) => calls.push(position) }));
    expect(calls).toEqual([2, 1, null]);
  });

  it("clears the position when the run ends while it still waits", async () => {
    const calls: (number | null)[] = [];
    const { fetch } = fakeFetch(() =>
      streamResponse([ndjson({ type: "queued", position: 3 }, { type: "error", message: "Stopped." })]),
    );
    await collect(config({ fetch, onQueued: (position) => calls.push(position) }));
    expect(calls).toEqual([3, null]);
  });
});

describe("createChatAdapter queued handling at stream end", () => {
  it("clears the position when the stream ends while the run still waits", async () => {
    const calls: (number | null)[] = [];
    const { fetch } = fakeFetch(() => streamResponse([ndjson({ type: "queued", position: 2 })]));
    await collect(config({ fetch, onQueued: (position) => calls.push(position) }));
    expect(calls).toEqual([2, null]);
  });

  it("never reports a position when no queued event arrives", async () => {
    const onQueued = vi.fn();
    const { fetch } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: "s", result: "", isError: false })]),
    );
    await collect(config({ fetch, onQueued }));
    expect(onQueued).not.toHaveBeenCalled();
  });
});

// ---- Follow stream and reply time. ----

// One reply: the meta, a text split across a tool call, and the done line.
const REPLY = [
  { type: "meta", model: "opus" },
  { type: "text", text: "Hel" },
  { type: "tool", id: "t1", name: "Read", path: "a.md" },
  { type: "tool_result", id: "t1", isError: false },
  { type: "text", text: "lo" },
  { type: "done", sessionId: "s9", result: "", isError: false },
];

/** A reply body of NDJSON lines. Open keeps it streaming until the signal aborts. */
function openReply(lines: unknown[], open: boolean, signal?: AbortSignal): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      if (!open) {
        controller.close();
        return;
      }
      signal?.addEventListener("abort", () =>
        controller.error(new DOMException("aborted", "AbortError")),
      );
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } });
}

/** Only abortSignal and messages are read: the follow stream reads no message. */
function runOptions(signal?: AbortSignal) {
  return { messages: [], abortSignal: signal ?? new AbortController().signal } as never;
}

/** Drains a run. The POST adapter and the follow stream type `run` differently, so it is read as an iterable. */
async function drain(run: (o: never) => unknown, signal?: AbortSignal) {
  const seen: ChatModelRunResult[] = [];
  for await (const update of run(runOptions(signal)) as AsyncIterable<ChatModelRunResult>) {
    seen.push(update);
  }
  return seen;
}

function sessionSpy() {
  return { load: vi.fn(() => null), save: vi.fn() };
}

// The browser's receive time of a reply's end. Only Date is faked, so streams run as usual.
const REPLIED_AT = new Date(2026, 10, 2, 14, 5, 30);

describe("reply time", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(REPLIED_AT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the last yield of a completed reply the browser's time, and no earlier yield a metadata", async () => {
    const post = createChatAdapter({
      endpoint: () => "/post",
      body: () => ({}),
      session: sessionSpy(),
      fetch: async () => openReply(REPLY, false),
    });

    const seen = await drain(post.run);

    expect(seen.at(-1)?.metadata).toEqual({ custom: { time: REPLIED_AT.toISOString() } });
    expect(seen.slice(0, -1).some((update) => "metadata" in update)).toBe(false);
  });

  it("gives a replayed follow reply the same final time", async () => {
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async () => openReply(REPLY, false),
      onUnavailable: vi.fn(),
    });

    const seen = await drain(follow);

    expect(seen.at(-1)?.metadata).toEqual({ custom: { time: REPLIED_AT.toISOString() } });
  });

  it("ends a failed POST reply with the time, after the error part", async () => {
    const onRunEnded = vi.fn();
    const adapter = createChatAdapter({
      endpoint: () => "/post",
      body: () => ({}),
      session: sessionSpy(),
      fetch: async () =>
        openReply([{ type: "tool", id: "t1", name: "Read" }, { type: "error", message: "boom" }], false),
      onRunEnded,
    });

    const seen = await drain(adapter.run);

    expect(seen.at(-1)).toEqual({
      content: [
        expect.objectContaining({ type: "tool-call", result: "done", isError: true }),
        { type: "text", text: "boom" },
      ],
      metadata: { custom: { time: REPLIED_AT.toISOString() } },
    });
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });
});

describe("follow stream", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(REPLIED_AT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("folds the replay like the POST run does, and saves the session the same way", async () => {
    const postFetch = vi.fn(async () => openReply(REPLY, false));
    const postSession = sessionSpy();
    const post = createChatAdapter({
      endpoint: () => "/post",
      body: () => ({}),
      session: postSession,
      fetch: postFetch,
    });
    const followFetch = vi.fn(async () => openReply(REPLY, false));
    const followSession = sessionSpy();
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: followSession,
      fetch: followFetch,
      onUnavailable: vi.fn(),
    });

    const postRun = await drain(post.run);
    const followRun = await drain(follow);

    expect(followRun).toEqual(postRun);
    expect(postRun.at(-1)).toEqual({
      content: [
        { type: "text", text: "Hel" },
        expect.objectContaining({ type: "tool-call", toolCallId: "t1", result: "done", isError: false }),
        { type: "text", text: "lo" },
      ],
      metadata: { custom: { time: REPLIED_AT.toISOString() } },
    });
    expect(followSession.save).toHaveBeenCalledWith("s9");
    expect(followSession.save.mock.calls).toEqual(postSession.save.mock.calls);
  });

  it("only GETs the follow URL and never POSTs", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => openReply(REPLY, false));
    const onUnavailable = vi.fn();
    const follow = createFollowStream({
      endpoint: () => "/api/v1/items/PROJ-1/chat/stream",
      session: sessionSpy(),
      fetch: fetchImpl,
      onUnavailable,
    });

    await drain(follow);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/api/v1/items/PROJ-1/chat/stream");
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ method: "GET" });
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it("answers 409 as ended, with no error part and no reply", async () => {
    const onUnavailable = vi.fn();
    const onRunEnded = vi.fn();
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async () => new Response("{}", { status: 409 }),
      onUnavailable,
      onRunEnded,
    });

    const seen = await drain(follow);

    expect(seen).toEqual([]);
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith("ended");
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("reports a connection failure as failed, with no error part", async () => {
    const onUnavailable = vi.fn();
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async () => {
        throw new TypeError("Failed to fetch");
      },
      onUnavailable,
    });

    const seen = await drain(follow);

    expect(seen).toEqual([]);
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith("failed");
  });

  it("reports a non-OK reply or a null body as failed", async () => {
    const onUnavailable = vi.fn();
    const failing = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async () => new Response("{}", { status: 500 }),
      onUnavailable,
    });
    const nullBody = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async () => new Response(null, { status: 200 }),
      onUnavailable,
    });

    await drain(failing);
    await drain(nullBody);

    expect(onUnavailable.mock.calls).toEqual([["failed"], ["failed"]]);
  });

  it("settles the open tool rows as failed on abort, ends once, and reports nothing", async () => {
    const controller = new AbortController();
    const onUnavailable = vi.fn();
    const onRunEnded = vi.fn();
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async (_input, init) =>
        openReply(
          [{ type: "meta", model: "opus" }, { type: "tool", id: "t1", name: "Read" }],
          true,
          init?.signal ?? undefined,
        ),
      onUnavailable,
      onRunEnded,
    });

    const seen: ChatModelRunResult[] = [];
    let thrown: unknown = null;
    try {
      for await (const update of follow(runOptions(controller.signal)) as AsyncIterable<ChatModelRunResult>) {
        seen.push(update);
        if (update.content?.some((part) => part.type === "tool-call" && part.result === undefined)) {
          controller.abort();
        }
      }
    } catch (error) {
      thrown = error;
    }

    expect((thrown as Error).name).toBe("AbortError");
    expect(seen.at(-1)).toEqual({
      content: [expect.objectContaining({ type: "tool-call", toolCallId: "t1", result: "done", isError: true })],
    });
    expect(onUnavailable).not.toHaveBeenCalled();
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("ends the follow fetch when the config signal aborts, and reports nothing", async () => {
    const paneAbort = new AbortController();
    const onUnavailable = vi.fn();
    const onRunEnded = vi.fn();
    let fetchSignal: AbortSignal | undefined;
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async (_input, init) => {
        fetchSignal = init?.signal ?? undefined;
        return openReply(
          [{ type: "meta", model: "opus" }, { type: "text", text: "Still " }],
          true,
          init?.signal ?? undefined,
        );
      },
      onUnavailable,
      onRunEnded,
      signal: paneAbort.signal,
    });

    const seen: ChatModelRunResult[] = [];
    let thrown: unknown = null;
    try {
      for await (const update of follow(runOptions()) as AsyncIterable<ChatModelRunResult>) {
        seen.push(update);
        if (seen.length === 1) paneAbort.abort();
      }
    } catch (error) {
      thrown = error;
    }

    expect((thrown as Error).name).toBe("AbortError");
    expect(fetchSignal?.aborted).toBe(true);
    expect(seen).toHaveLength(1);
    expect(onUnavailable).not.toHaveBeenCalled();
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("aborts the follow when the run signal aborts, even with a pane signal set", async () => {
    const runAbort = new AbortController();
    const paneAbort = new AbortController();
    let fetchSignal: AbortSignal | undefined;
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async (_input, init) => {
        fetchSignal = init?.signal ?? undefined;
        return openReply([{ type: "meta", model: "opus" }], true, init?.signal ?? undefined);
      },
      onUnavailable: vi.fn(),
      signal: paneAbort.signal,
    });

    const seen: ChatModelRunResult[] = [];
    let thrown: unknown = null;
    try {
      for await (const update of follow(runOptions(runAbort.signal)) as AsyncIterable<ChatModelRunResult>) {
        seen.push(update);
        runAbort.abort();
      }
    } catch (error) {
      thrown = error;
    }

    expect((thrown as Error).name).toBe("AbortError");
    expect(seen).toHaveLength(1);
    expect(fetchSignal?.aborted).toBe(true);
    expect(paneAbort.signal.aborted).toBe(false);
  });

  it("settles an open tool as failed when the stream errors, reports failed, and does not throw", async () => {
    const onUnavailable = vi.fn();
    const onRunEnded = vi.fn();
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async () => {
        const encoder = new TextEncoder();
        let pulls = 0;
        const body = new ReadableStream<Uint8Array>({
          pull(controller) {
            pulls += 1;
            if (pulls === 1) {
              controller.enqueue(encoder.encode(`${JSON.stringify({ type: "meta", model: "opus" })}\n`));
              controller.enqueue(encoder.encode(`${JSON.stringify({ type: "tool", id: "t1", name: "Read" })}\n`));
            } else {
              controller.error(new Error("reset"));
            }
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } });
      },
      onUnavailable,
      onRunEnded,
    });

    const seen = await drain(follow);

    expect(seen.at(-1)).toEqual({
      content: [expect.objectContaining({ type: "tool-call", toolCallId: "t1", result: "done", isError: true })],
    });
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith("failed");
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });

  it("reports queued events on a follow and clears them at the first other event", async () => {
    const calls: (number | null)[] = [];
    const follow = createFollowStream({
      endpoint: () => "/stream",
      session: sessionSpy(),
      fetch: async () =>
        openReply(
          [{ type: "queued", position: 2 }, { type: "queued", position: 1 }, ...REPLY],
          false,
        ),
      onUnavailable: vi.fn(),
      onQueued: (position) => calls.push(position),
    });

    await drain(follow);

    expect(calls).toEqual([2, 1, null]);
  });
});

describe("POST run with the shared reader", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(REPLIED_AT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("still settles the tool rows and ends once when the reply fails", async () => {
    const onRunEnded = vi.fn();
    const adapter = createChatAdapter({
      endpoint: () => "/post",
      body: () => ({}),
      session: sessionSpy(),
      fetch: async () =>
        openReply([{ type: "tool", id: "t1", name: "Read" }, { type: "error", message: "boom" }], false),
      onRunEnded,
    } satisfies ChatAdapterConfig);

    const seen = await drain(adapter.run);

    expect(seen.at(-1)).toEqual({
      content: [
        expect.objectContaining({ type: "tool-call", result: "done", isError: true }),
        { type: "text", text: "boom" },
      ],
      metadata: { custom: { time: REPLIED_AT.toISOString() } },
    });
    expect(onRunEnded).toHaveBeenCalledTimes(1);
  });
});

describe("readActionError", () => {
  it("reads the error field of a JSON body", async () => {
    const response = new Response(JSON.stringify({ error: "Turn in progress" }), { status: 409 });
    expect(await readActionError(response)).toBe("Turn in progress");
  });

  it("reads the detail field of a FastAPI body", async () => {
    const response = new Response(JSON.stringify({ detail: "Bad idea" }), { status: 400 });
    expect(await readActionError(response)).toBe("Bad idea");
  });

  it("falls back to the status when the body has no reason", async () => {
    const response = new Response(JSON.stringify({}), { status: 500 });
    expect(await readActionError(response)).toBe("The action failed (HTTP 500).");
  });

  it("falls back to the status for a body that is not JSON", async () => {
    const response = new Response("oops", { status: 502 });
    expect(await readActionError(response)).toBe("The action failed (HTTP 502).");
  });

  it("skips an empty error and uses detail", async () => {
    const response = new Response(JSON.stringify({ error: "", detail: "x" }), { status: 400 });
    expect(await readActionError(response)).toBe("x");
  });
});

/** A user message with the given text and attachments, as the thread passes it to the adapter. */
function optionsWithAttachments(attachments: object[], text = "look") {
  return {
    messages: [
      { id: "msg-1", role: "user", content: [{ type: "text", text }], attachments },
    ],
    abortSignal: new AbortController().signal,
  } as never;
}

/** A complete image attachment that carries its file. */
function imageAttachment(name: string, type = "image/png", bytes = "img"): object {
  return {
    id: `att-${name}`,
    type: "image",
    name,
    contentType: type,
    status: { type: "complete" },
    content: [],
    file: new File([bytes], name, { type }),
  };
}

describe("createChatAdapter multipart send", () => {
  /** Runs one message with the attachments and returns the fetch call. */
  async function sendWith(
    body: (request: object) => unknown,
    attachments: object[],
    text = "look",
  ) {
    const { fetch, calls } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: null, result: "", isError: false })]),
    );
    const adapter = createChatAdapter(
      config({ body: body as ChatAdapterConfig["body"], fetch }),
    );
    const run = adapter.run(optionsWithAttachments(attachments, text)) as AsyncGenerator<Yielded>;
    const yielded: Yielded[] = [];
    for await (const state of run) yielded.push(state);
    return { calls, yielded };
  }

  it("TC1: no attachments gives the 0.7.0 JSON body and content-type", async () => {
    const { calls } = await sendWith((request) => request, []);
    const [, init] = calls[0] ?? [];
    expect(init?.body).toBe(
      JSON.stringify({ message: "look", messageId: "msg-1", sessionId: null }),
    );
    expect(init?.headers).toEqual({ "content-type": "application/json" });
  });

  it("TC2: one attachment with body {message, messageId} gives a FormData with the fields and one attachments part named as the file", async () => {
    const { calls } = await sendWith((request) => request, [imageAttachment("a.png")]);
    const form = calls[0]?.[1]?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("message")).toBe("look");
    expect(form.get("messageId")).toBe("msg-1");
    const parts = form.getAll("attachments") as File[];
    expect(parts).toHaveLength(1);
    expect(parts[0]?.name).toBe("a.png");
  });

  it("TC3: number, boolean, object and null fields are flattened; null is skipped", async () => {
    const { calls } = await sendWith(
      () => ({ message: "m", count: 1, flag: true, meta: { a: 1 }, none: null }),
      [imageAttachment("a.png")],
    );
    const form = calls[0]?.[1]?.body as FormData;
    expect(form.get("count")).toBe("1");
    expect(form.get("flag")).toBe("true");
    expect(form.get("meta")).toBe('{"a":1}');
    expect(form.has("none")).toBe(false);
  });

  it("TC4: three attachments give three attachments parts in message order", async () => {
    const { calls } = await sendWith((request) => request, [
      imageAttachment("one.png"),
      imageAttachment("two.jpg", "image/jpeg"),
      imageAttachment("three.webp", "image/webp"),
    ]);
    const form = calls[0]?.[1]?.body as FormData;
    const names = (form.getAll("attachments") as File[]).map((file) => file.name);
    expect(names).toEqual(["one.png", "two.jpg", "three.webp"]);
  });

  it("TC5: a multipart request sets no content-type header", async () => {
    const { calls } = await sendWith((request) => request, [imageAttachment("a.png")]);
    const init = calls[0]?.[1];
    expect(init?.body).toBeInstanceOf(FormData);
    expect(init?.headers).toBeUndefined();
  });

  it("TC6: a body that returns a string yields the D9 text and makes no request", async () => {
    const { calls, yielded } = await sendWith(() => "not an object", [imageAttachment("a.png")]);
    expect(calls).toHaveLength(0);
    expect(last(yielded)).toEqual([
      { type: "text", text: "The request body must be an object to send images." },
    ]);
  });

  it("TC7: an attachment without a file (restored) gives the JSON request", async () => {
    const restored = { id: "r", type: "image", name: "r.png", status: { type: "complete" }, content: [] };
    const { calls } = await sendWith((request) => request, [restored]);
    expect(calls[0]?.[1]?.headers).toEqual({ "content-type": "application/json" });
    expect(typeof calls[0]?.[1]?.body).toBe("string");
  });

  it("TC8: a retry of the same message posts the files again", async () => {
    const attachments = [imageAttachment("a.png")];
    const { fetch, calls } = fakeFetch(() =>
      streamResponse([ndjson({ type: "done", sessionId: null, result: "", isError: false })]),
    );
    const adapter = createChatAdapter(config({ fetch }));
    for (let attempt = 0; attempt < 2; attempt++) {
      const run = adapter.run(optionsWithAttachments(attachments)) as AsyncGenerator<Yielded>;
      const yielded: Yielded[] = [];
      for await (const state of run) yielded.push(state);
      expect(yielded.length).toBeGreaterThan(0);
    }
    expect(calls).toHaveLength(2);
    for (const [, init] of calls) {
      const form = init?.body as FormData;
      expect(form).toBeInstanceOf(FormData);
      expect((form.getAll("attachments") as File[]).map((file) => file.name)).toEqual(["a.png"]);
    }
  });
});

describe("transcriptToThreadMessages user attachments", () => {
  it("TC1: a user row without attachments maps as in 0.7.0", () => {
    const [message] = transcriptToThreadMessages([{ role: "user", text: "hi" }]);
    expect(message).toStrictEqual({ role: "user", content: [{ type: "text", text: "hi" }] });
  });

  it("TC2: a user row with two attachments maps to complete image attachments with D13 ids", () => {
    const [, message] = transcriptToThreadMessages([
      { role: "user", text: "hi" },
      {
        role: "user",
        text: "two",
        attachments: [
          { url: "/files/a.png", name: "a.png", contentType: "image/png" },
          { url: "/files/b.jpg", name: "b.jpg", contentType: "image/jpeg" },
        ],
      },
    ]);
    expect(message).toStrictEqual({
      role: "user",
      content: [{ type: "text", text: "two" }],
      attachments: [
        {
          id: "transcript-1-0",
          type: "image",
          name: "a.png",
          contentType: "image/png",
          status: { type: "complete" },
          content: [{ type: "image", image: "/files/a.png" }],
        },
        {
          id: "transcript-1-1",
          type: "image",
          name: "b.jpg",
          contentType: "image/jpeg",
          status: { type: "complete" },
          content: [{ type: "image", image: "/files/b.jpg" }],
        },
      ],
    });
  });

  it("TC3: an empty attachments list gives no attachments key", () => {
    const [message] = transcriptToThreadMessages([
      { role: "user", text: "hi", attachments: [] },
    ]);
    expect(message).not.toHaveProperty("attachments");
  });

  it("TC4: an attachment without contentType has no contentType key", () => {
    const [message] = transcriptToThreadMessages([
      { role: "user", text: "hi", attachments: [{ url: "/f/x", name: "x" }] },
    ]);
    const attachment = (message as unknown as { attachments: object[] }).attachments[0];
    expect(attachment).not.toHaveProperty("contentType");
    expect(attachment).toMatchObject({ id: "transcript-0-0", name: "x" });
  });
});

describe("compact event", () => {
  it("TC1: meta, compact auto, text, done gives the compact data part, then the text, with a time", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "meta", model: "m" },
          { type: "compact", trigger: "auto" },
          { type: "text", text: "Hi" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(last(yielded)).toEqual([
      { type: "data", name: "compact", data: { trigger: "auto", time: expect.any(String) } },
      { type: "text", text: "Hi" },
    ]);
  });

  it("TC2: text A, compact manual, text B keeps the order and starts a new text part after compact", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "text", text: "A" },
          { type: "compact", trigger: "manual" },
          { type: "text", text: "B" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(last(yielded)).toEqual([
      { type: "text", text: "A" },
      expect.objectContaining({ type: "data", name: "compact", data: expect.objectContaining({ trigger: "manual" }) }),
      { type: "text", text: "B" },
    ]);
  });

  it("TC3: a stream with no compact event gives the same parts as today", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([
        ndjson(
          { type: "text", text: "A" },
          { type: "text", text: "B" },
          { type: "done", sessionId: "s", result: "", isError: false },
        ),
      ]),
    );
    const yielded = await collect(config({ fetch }));

    expect(last(yielded)).toEqual([{ type: "text", text: "AB" }]);
  });

  it("TC4: the compact part's data.time parses as a valid date", async () => {
    const { fetch } = fakeFetch(() =>
      streamResponse([ndjson({ type: "compact", trigger: "auto" }, { type: "done", sessionId: "s", result: "", isError: false })]),
    );
    const yielded = await collect(config({ fetch }));
    const part = last(yielded)[0] as { data: { time: string } };

    expect(Number.isNaN(Date.parse(part.data.time))).toBe(false);
  });
});

describe("transcript compact part", () => {
  it("TC1: an assistant message with only a compact part imports as one data part with its createdAt", () => {
    const messages = transcriptToThreadMessages([
      { role: "assistant", parts: [{ type: "compact", trigger: "auto", createdAt: "2026-11-12T14:07:00Z" }] },
    ]);

    expect(messages).toEqual([
      {
        role: "assistant",
        content: [{ type: "data", name: "compact", data: { trigger: "auto", time: "2026-11-12T14:07:00Z" } }],
      },
    ]);
  });

  it("TC2: a compact part with createdAt null has no time key", () => {
    const [message] = transcriptToThreadMessages([
      { role: "assistant", parts: [{ type: "compact", trigger: "manual", createdAt: null }] },
    ]);

    expect(message?.content).toEqual([{ type: "data", name: "compact", data: { trigger: "manual" } }]);
    expect(Object.keys((message?.content[0] as { data: object }).data)).toEqual(["trigger"]);
  });

  it("TC3: a compact part with no createdAt on the message has no time key", () => {
    const [message] = transcriptToThreadMessages([
      { role: "assistant", parts: [{ type: "compact", trigger: "auto" }] },
    ]);

    expect(message?.content).toEqual([{ type: "data", name: "compact", data: { trigger: "auto" } }]);
    expect(Object.keys((message?.content[0] as { data: object }).data)).toEqual(["trigger"]);
  });

  it("TC4: text, compact manual, text keeps the order", () => {
    const [message] = transcriptToThreadMessages([
      {
        role: "assistant",
        parts: [
          { type: "text", text: "Before." },
          { type: "compact", trigger: "manual" },
          { type: "text", text: "After." },
        ],
      },
    ]);

    expect(message?.content).toEqual([
      { type: "text", text: "Before." },
      { type: "data", name: "compact", data: { trigger: "manual" } },
      { type: "text", text: "After." },
    ]);
  });
});
