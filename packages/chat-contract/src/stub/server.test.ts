import { afterEach, describe, expect, it } from "vitest";
import { validate } from "../conformance/schema";
import { createStore, startStub, type StubHandle } from "./server";

type Json = Record<string, unknown>;

interface TurnBody {
  turnId: string;
  chatId: string;
  state: string;
  endedAt: string | null;
  pendingAction: { id: string } | null;
  error: { code: string } | null;
}

const handles: StubHandle[] = [];

async function stub(options?: Parameters<typeof startStub>[0]): Promise<StubHandle> {
  const handle = await startStub(options);
  handles.push(handle);
  return handle;
}

afterEach(async () => {
  for (const handle of handles.splice(0)) await handle.close();
});

async function call(base: string, method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text === "" ? undefined : (JSON.parse(text) as Json) };
}

/** Yields NDJSON lines as they arrive. */
async function* lines(base: string, path: string): AsyncGenerator<Json> {
  const res = await fetch(base + path);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.trim() !== "") yield JSON.parse(line) as Json;
      index = buffer.indexOf("\n");
    }
  }
}

async function collect(base: string, path: string): Promise<Json[]> {
  const out: Json[] = [];
  for await (const event of lines(base, path)) out.push(event);
  return out;
}

async function settle<T>(attempt: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < 20; i++) {
    try {
      return await attempt();
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw lastError;
}

async function startTurn(base: string, message: string) {
  const started = await call(base, "POST", "/chats", { message });
  return { chatId: started.body!.chatId as string, turn: started.body!.turn as TurnBody };
}

async function waitForState(base: string, chatId: string, turnId: string, states: string[]): Promise<TurnBody> {
  for (let i = 0; i < 200; i++) {
    const turn = await call(base, "GET", `/chats/${chatId}/turns/${turnId}`);
    const body = turn.body as unknown as TurnBody;
    if (states.includes(body.state)) return body;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`turn never reached ${states.join("|")}`);
}

describe("stub routes (3.1)", () => {
  it("TC1: POST /chats {} → 201 with turn null", async () => {
    const { url } = await stub();
    const res = await call(url, "POST", "/chats", {});
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ chatId: expect.any(String), turn: null });
  });

  it("TC2: POST /chats with a message → 201 with a non-terminal turn", async () => {
    const { url } = await stub();
    const res = await call(url, "POST", "/chats", { message: "conformance:reply" });
    expect(res.status).toBe(201);
    expect(["queued", "running"]).toContain((res.body!.turn as { state: string }).state);
  });

  it("TC3: a stream of a done turn replays every event, ends with done, and closes", async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "conformance:reply");
    await waitForState(url, chatId, turn.turnId, ["done"]);
    const events = await collect(url, `/chats/${chatId}/turns/${turn.turnId}/stream`);
    expect(events[0]!.type).toBe("meta");
    expect(events.at(-1)!.type).toBe("done");
    expect(events.filter((e) => e.type === "text").length).toBeGreaterThan(0);
  });

  it("TC4: an unknown chat → 404 {error, code: not_found}", async () => {
    const { url } = await stub();
    const res = await call(url, "GET", "/chats/unknown");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: expect.any(String), code: "not_found" });
  });

  it("TC5: an empty message → 400 {error, code: invalid_request}", async () => {
    const { url } = await stub();
    const { chatId } = await startTurn(url, "conformance:reply");
    const res = await call(url, "POST", `/chats/${chatId}/turns`, { message: "" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: expect.any(String), code: "invalid_request" });
  });

  it("TC6: two concurrent stream readers get the same events in the same order", async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "conformance:tool");
    const path = `/chats/${chatId}/turns/${turn.turnId}/stream`;
    const [a, b] = await Promise.all([collect(url, path), collect(url, path)]);
    expect(a).toEqual(b);
    expect(a.at(-1)!.type).toBe("done");
  });
});

describe("stub scenarios (3.2)", () => {
  it("TC1: conformance:tool → meta, tool, tool_result with the same id, done isError false", async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "conformance:tool");
    const events = await collect(url, `/chats/${chatId}/turns/${turn.turnId}/stream`);
    expect(events.map((e) => e.type)).toEqual(["meta", "tool", "tool_result", "done"]);
    expect(events[2]!.id).toBe(events[1]!.id);
    expect(events[3]!.isError).toBe(false);
  });

  // retry: timing checks can miss on a loaded host (R2).
  it("TC2: conformance:slow emits text at least every 500 ms; stop ends it with aborted", { timeout: 30_000, retry: 2 }, async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "conformance:slow");
    const path = `/chats/${chatId}/turns/${turn.turnId}/stream`;
    const received: { type: string; at: number }[] = [];
    let last = Date.now();
    const gaps: number[] = [];
    let stopped = false;
    const seen: Json[] = [];
    for await (const event of lines(url, path)) {
      seen.push(event);
      if (event.type === "text") {
        const now = Date.now();
        gaps.push(now - last);
        last = now;
        received.push({ type: event.type, at: now });
        if (gaps.length === 4 && !stopped) {
          stopped = true;
          expect((await call(url, "POST", `/chats/${chatId}/turns/${turn.turnId}/stop`, {})).status).toBe(202);
        }
      }
    }
    expect(Math.max(...gaps.slice(1))).toBeLessThan(500);
    const end = seen.at(-1)!;
    expect(end).toMatchObject({ type: "error", code: "aborted" });
    const state = await call(url, "GET", `/chats/${chatId}/turns/${turn.turnId}`);
    expect(state.body!.state).toBe("stopped");
  });

  it("conformance:slow runs for at least 5 s before done, with text at least every 500 ms", { timeout: 30_000, retry: 2 }, async () => {
    const { url } = await stub();
    const started = Date.now();
    const { chatId, turn } = await startTurn(url, "conformance:slow");
    const path = `/chats/${chatId}/turns/${turn.turnId}/stream`;
    const textAt: number[] = [];
    const events: Json[] = [];
    let doneAt = 0;
    for await (const event of lines(url, path)) {
      events.push(event);
      if (event.type === "text") textAt.push(Date.now());
      if (event.type === "done") doneAt = Date.now();
    }
    expect(events.at(-1)).toMatchObject({ type: "done", isError: false });
    expect(doneAt - started).toBeGreaterThanOrEqual(5000);
    let maxGap = 0;
    for (let i = 1; i < textAt.length; i++) maxGap = Math.max(maxGap, textAt[i]! - textAt[i - 1]!);
    expect(maxGap).toBeLessThan(500);
  });

  it("TC3: conformance:action then apply → action_result apply, text, done", async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "conformance:action");
    const pending = await waitForState(url, chatId, turn.turnId, ["awaiting_action"]);
    const decision = await call(url, "POST", `/chats/${chatId}/turns/${turn.turnId}/actions/${pending.pendingAction!.id}`, {
      decision: "apply",
    });
    expect(decision.status).toBe(202);
    const events = await collect(url, `/chats/${chatId}/turns/${turn.turnId}/stream`);
    const tail = events.slice(-3).map((e) => e.type);
    expect(tail).toEqual(["action_result", "text", "done"]);
    expect(events.at(-3)!.decision).toBe("apply");
  });

  it("TC4: conformance:action then deny → action_result deny, done; a second decision → 409 action_not_pending", async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "conformance:action");
    const pending = await waitForState(url, chatId, turn.turnId, ["awaiting_action"]);
    const actionPath = `/chats/${chatId}/turns/${turn.turnId}/actions/${pending.pendingAction!.id}`;
    expect((await call(url, "POST", actionPath, { decision: "deny" })).status).toBe(202);
    const events = await collect(url, `/chats/${chatId}/turns/${turn.turnId}/stream`);
    expect(events.slice(-2).map((e) => e.type)).toEqual(["action_result", "done"]);
    expect(events.at(-2)!.decision).toBe("deny");
    const second = await call(url, "POST", actionPath, { decision: "deny" });
    expect(second.status).toBe(409);
    expect(second.body!.code).toBe("action_not_pending");
  });

  it("TC5: conformance:fail → meta, error with code exit, state failed", async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "conformance:fail");
    const state = await waitForState(url, chatId, turn.turnId, ["failed"]);
    expect(state.error).toMatchObject({ code: "exit" });
    const events = await collect(url, `/chats/${chatId}/turns/${turn.turnId}/stream`);
    expect(events.map((e) => e.type)).toEqual(["meta", "error"]);
    expect(events[1]!.code).toBe("exit");
  });

  it("TC6: plain text 'hello' → the reply events", async () => {
    const { url } = await stub();
    const { chatId, turn } = await startTurn(url, "hello");
    const events = await collect(url, `/chats/${chatId}/turns/${turn.turnId}/stream`);
    expect(events[0]!.type).toBe("meta");
    expect(events.at(-1)!.type).toBe("done");
    expect(events.some((e) => e.type === "text")).toBe(true);
  });
});

describe("stub restart (3.3)", () => {
  it("a running turn becomes failed with interrupted, and its stream ends with an error event", async () => {
    const store = createStore();
    const first = await stub({ store });
    const { chatId, turn } = await startTurn(first.url, "conformance:slow");
    await waitForState(first.url, chatId, turn.turnId, ["running"]);
    await first.close();
    handles.pop();

    const port = Number(new URL(first.url).port);
    const second = await stub({ store, port });
    expect(second.url).toBe(first.url);
    // The first request can reuse a keep-alive socket the restart closed; poll until it answers.
    const state = await settle(() => call(second.url, "GET", `/chats/${chatId}/turns/${turn.turnId}`));
    expect(state.body!.state).toBe("failed");
    expect(state.body!.error).toMatchObject({ code: "interrupted" });
    const events = await collect(second.url, `/chats/${chatId}/turns/${turn.turnId}/stream`);
    expect(events.at(-1)).toMatchObject({ type: "error", code: "interrupted" });
  });
});

describe("stub multipart send", () => {
  const MAX_BYTES = 10_485_760;
  const SIGNATURE: Record<string, number[]> = {
    "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "image/jpeg": [0xff, 0xd8, 0xff],
    "image/gif": [...Buffer.from("GIF89a")],
    "image/webp": [...Buffer.from("RIFF\0\0\0\0WEBP")],
  };

  /** An image File that starts with its format's signature and is padded to `size` bytes. */
  function image(type: string, size = 1024, name = `pic.${type.slice(6)}`): File {
    const bytes = new Uint8Array(size);
    bytes.set(SIGNATURE[type] ?? []);
    return new File([bytes], name, { type });
  }

  async function newChat(base: string): Promise<string> {
    const res = await call(base, "POST", "/chats", {});
    return res.body!.chatId as string;
  }

  /** Sends a multipart body with no content-type header, so fetch sets the boundary. */
  async function sendForm(base: string, chatId: string, parts: [string, string | File][]) {
    const form = new FormData();
    for (const [name, value] of parts) form.append(name, value);
    const res = await fetch(`${base}/chats/${chatId}/turns`, { method: "POST", body: form });
    const text = await res.text();
    return { status: res.status, body: text === "" ? undefined : (JSON.parse(text) as Json) };
  }

  it("TC1: multipart with message and four images of the four types → 202, valid TurnState, message equals the text", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const parts: [string, string | File][] = [
      ["message", "conformance:reply"],
      ["attachments", image("image/png")],
      ["attachments", image("image/jpeg")],
      ["attachments", image("image/gif")],
      ["attachments", image("image/webp")],
    ];
    const res = await sendForm(url, chatId, parts);
    expect(res.status).toBe(202);
    expect(validate("TurnState", res.body)).toEqual({ valid: true, errors: "" });
    expect(res.body!.message).toBe("conformance:reply");
  });

  it("TC2: one image of exactly 10485760 bytes → 202", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const res = await sendForm(url, chatId, [
      ["message", "conformance:reply"],
      ["attachments", image("image/webp", MAX_BYTES, "big.webp")],
    ]);
    expect(res.status).toBe(202);
  });

  it("TC3: one image of 10485761 bytes → 400 invalid_request", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const res = await sendForm(url, chatId, [
      ["message", "conformance:reply"],
      ["attachments", image("image/png", MAX_BYTES + 1)],
    ]);
    expect(res.status).toBe(400);
    expect(validate("ErrorResponse", res.body).valid).toBe(true);
    expect(res.body!.code).toBe("invalid_request");
  });

  it("TC4: five image parts → 400 invalid_request", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const images = Array.from({ length: 5 }, () => ["attachments", image("image/png")] as [string, File]);
    const res = await sendForm(url, chatId, [["message", "conformance:reply"], ...images]);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: expect.any(String), code: "invalid_request" });
  });

  it("TC5: one text/plain part → 400 invalid_request", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const text = new File(["hello"], "note.txt", { type: "text/plain" });
    const res = await sendForm(url, chatId, [["message", "conformance:reply"], ["attachments", text]]);
    expect(res.status).toBe(400);
    expect(res.body!.code).toBe("invalid_request");
  });

  it("TC6: empty message with one PNG → 400 invalid_request", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const res = await sendForm(url, chatId, [
      ["message", ""],
      ["attachments", image("image/png")],
    ]);
    expect(res.status).toBe(400);
    expect(res.body!.code).toBe("invalid_request");
  });

  it("TC7: an unknown form field → 400 invalid_request", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const res = await sendForm(url, chatId, [
      ["message", "conformance:reply"],
      ["extra", "x"],
    ]);
    expect(res.status).toBe(400);
    expect(res.body!.code).toBe("invalid_request");
  });

  it("TC8: JSON send is unchanged → 202", async () => {
    const { url } = await stub();
    const chatId = await newChat(url);
    const res = await call(url, "POST", `/chats/${chatId}/turns`, { message: "conformance:reply" });
    expect(res.status).toBe(202);
  });

  it("TC9: fault acceptAnyAttachment with a text/plain part → 202", async () => {
    const { url } = await stub({ faults: { acceptAnyAttachment: true } });
    const chatId = await newChat(url);
    const text = new File(["hello"], "note.txt", { type: "text/plain" });
    const res = await sendForm(url, chatId, [["message", "conformance:reply"], ["attachments", text]]);
    expect(res.status).toBe(202);
  });
});
