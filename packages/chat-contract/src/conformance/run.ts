/**
 * Conformance suite for the chat turn contract (D9). Runs the checks against any backend URL.
 * Every response body and stream line is validated against contract/chat-turn.openapi.json, and
 * every request is timed against the 1 s rule (D6). Each check uses its own chat.
 */
import { validate } from "./schema.ts";

export type CheckStatus = "pass" | "fail" | "skip";

export interface CheckResult {
  name: string;
  status: CheckStatus;
  detail?: string;
}

export interface ConformanceOptions {
  baseUrl: string;
  /** Breaks the backend (for example by restarting it). Without it the restart check is skipped. */
  restart?: () => Promise<void>;
  /** Bounds slow work: a stop to end, a restarted server to answer. Default 10000 ms. */
  settleTimeoutMs?: number;
  /** Runs the attachments check, which sends images as multipart. Without it the check is skipped. */
  attachments?: boolean;
}

/** The 1 s rule (D6), in milliseconds. */
export const RULE_MS = 1000;

/**
 * The slow scenario sends a text at least every 500 ms (D8). The extra 500 ms is slack for network
 * and host load, so a gap above 1000 ms between live text events fails `reattach`.
 */
export const SLOW_MAX_GAP_MS = 1000;

/**
 * The slow scenario runs at least 5 s (D8). The 500 ms less is slack for network and host load, so
 * a slow turn that ends sooner than 4500 ms after its send fails `reattach`.
 */
export const SLOW_MIN_MS = 4500;

export const CHECK_NAMES = [
  "start",
  "send-and-stream",
  "tool",
  "turn-in-progress",
  "stop",
  "reattach",
  "replay-ended",
  "fail",
  "retry",
  "action-apply",
  "action-deny",
  "read-chat",
  "errors",
  "attachments",
  "restart",
] as const;

type Json = Record<string, unknown>;

interface Reply {
  status: number;
  body: unknown;
}

/** Collects the 1 s rule violations and the streams a check opened, and runs requests. */
class Client {
  readonly violations: string[] = [];
  private readonly streams: EventStream[] = [];

  constructor(
    readonly baseUrl: string,
    readonly settleMs: number,
    readonly restart: (() => Promise<void>) | undefined,
    readonly attachments: boolean,
  ) {}

  async request(method: string, path: string, body?: unknown): Promise<Reply> {
    return this.send(
      method,
      path,
      body === undefined ? undefined : { contentType: "application/json", body: JSON.stringify(body) },
    );
  }

  /** A multipart send. No content-type is set, so fetch writes the boundary. */
  async requestForm(path: string, form: FormData): Promise<Reply> {
    return this.send("POST", path, { body: form });
  }

  private async send(
    method: string,
    path: string,
    payload?: { contentType?: string; body: string | FormData },
  ): Promise<Reply> {
    const started = performance.now();
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: payload?.contentType === undefined ? undefined : { "content-type": payload.contentType },
      body: payload?.body,
      signal: AbortSignal.timeout(this.settleMs),
    });
    const text = await res.text();
    this.timed(method, path, performance.now() - started);
    let parsed: unknown;
    if (text !== "") {
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(`${method} ${path} answered a body that is not JSON: ${text.slice(0, 200)}`);
      }
    }
    return { status: res.status, body: parsed };
  }

  async openStream(path: string): Promise<EventStream> {
    const stream = await EventStream.open(this, path);
    this.streams.push(stream);
    return stream;
  }

  closeStreams(): void {
    for (const stream of this.streams.splice(0)) stream.close();
  }

  timed(method: string, path: string, ms: number): void {
    if (ms > RULE_MS) {
      this.violations.push(`${method} ${path} took ${Math.round(ms)} ms (the limit is ${RULE_MS} ms)`);
    }
  }
}

/** One NDJSON stream: each line is parsed and validated as a ChatEvent when it is read. */
class EventStream {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly decoder = new TextDecoder();
  private buffer = "";
  private ended = false;

  private constructor(
    private readonly client: Client,
    reader: ReadableStreamDefaultReader<Uint8Array>,
  ) {
    this.reader = reader;
  }

  static async open(client: Client, path: string): Promise<EventStream> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), client.settleMs);
    const started = performance.now();
    let res: Response;
    try {
      res = await fetch(client.baseUrl + path, { signal: controller.signal });
    } catch (err) {
      throw new Error(`GET ${path} did not answer headers within ${client.settleMs} ms: ${messageOf(err)}`, { cause: err });
    } finally {
      clearTimeout(timer);
    }
    client.timed("GET", path, performance.now() - started);
    if (res.status !== 200) {
      const text = await res.text();
      throw new Error(`GET ${path} answered ${res.status}, expected 200: ${text.slice(0, 200)}`);
    }
    const type = res.headers.get("content-type") ?? "";
    if (!type.includes("application/x-ndjson")) {
      throw new Error(`GET ${path} answered content-type "${type}", expected application/x-ndjson`);
    }
    if (!res.body) throw new Error(`GET ${path} answered no body`);
    return new EventStream(client, res.body.getReader());
  }

  /** The next event, or undefined when the stream has closed. Throws on a bad line or a timeout. */
  async next(): Promise<Json | undefined> {
    for (;;) {
      const index = this.buffer.indexOf("\n");
      if (index >= 0) {
        const line = this.buffer.slice(0, index);
        this.buffer = this.buffer.slice(index + 1);
        if (line.trim() !== "") return parseEventLine(line);
        continue;
      }
      if (this.ended) {
        const rest = this.buffer.trim();
        this.buffer = "";
        return rest === "" ? undefined : parseEventLine(rest);
      }
      const chunk = await this.readWithTimeout();
      if (chunk.done) {
        this.ended = true;
      } else {
        this.buffer += this.decoder.decode(chunk.value, { stream: true });
      }
    }
  }

  private async readWithTimeout(): Promise<ReadableStreamReadResult<Uint8Array>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no stream line within ${this.client.settleMs} ms`)), this.client.settleMs);
    });
    try {
      return await Promise.race([this.reader.read(), timeout]);
    } catch (err) {
      this.close();
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  close(): void {
    this.reader.cancel().catch(() => undefined);
  }
}

function parseEventLine(line: string): Json {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    throw new Error(`stream line is not valid JSON: ${line.slice(0, 200)}`);
  }
  const result = validate("ChatEvent", event);
  if (!result.valid) throw new Error(`stream line is not a ChatEvent: ${line.slice(0, 200)} (${result.errors})`);
  return event as Json;
}

async function readAll(stream: EventStream): Promise<Json[]> {
  const events: Json[] = [];
  for (;;) {
    const event = await stream.next();
    if (event === undefined) return events;
    events.push(event);
  }
}

// ---------------------------------------------------------------- assertions and helpers

function expect(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function expectStatus(reply: Reply, status: number, label: string): void {
  expect(reply.status === status, `${label} answered ${reply.status}, expected ${status}: ${JSON.stringify(reply.body)}`);
}

function expectValid(name: string, value: unknown, label: string): void {
  const result = validate(name, value);
  expect(result.valid, `${label} does not match ${name}: ${result.errors}`);
}

function expectError(reply: Reply, status: number, code: string, label: string): void {
  expectStatus(reply, status, label);
  expectValid("ErrorResponse", reply.body, label);
  expect((reply.body as Json).code === code, `${label} has code ${String((reply.body as Json).code)}, expected ${code}`);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isTerminal(event: Json): boolean {
  return event.type === "done" || event.type === "error";
}

/** The D5 order: zero or more queued, then meta, then content, then exactly one terminal event last. */
function orderProblem(events: Json[]): string | undefined {
  const types = events.map((e) => String(e.type));
  let i = 0;
  while (i < types.length && types[i] === "queued") i += 1;
  if (types[i] !== "meta") return `expected meta after the queued events, got ${types[i] ?? "no event"}`;
  for (let j = i + 1; j < types.length; j += 1) {
    if (types[j] === "queued" || types[j] === "meta") return `${types[j]} event after the first meta`;
  }
  const terminals = events.filter(isTerminal).length;
  if (terminals !== 1) return `expected exactly one terminal event, got ${terminals}`;
  if (!isTerminal(events[events.length - 1]!)) return "the terminal event is not the last line";
  return undefined;
}

/** The first bytes of each image type, so a backend that sniffs the bytes sees the declared type (D11). */
const IMAGE_SIGNATURES: Record<string, number[]> = {
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/gif": Array.from(new TextEncoder().encode("GIF89a")),
  "image/webp": Array.from(new TextEncoder().encode("RIFF\0\0\0\0WEBP")),
};

/** The attachment size limit of the contract, in bytes (D10). */
const ATTACHMENT_MAX_BYTES = 10_485_760;

/** A test image of `size` bytes that starts with its type's signature and is padded after it. */
function testImage(type: string, size: number, name: string): File {
  const bytes = new Uint8Array(size);
  bytes.set(IMAGE_SIGNATURES[type] ?? []);
  return new File([bytes], name, { type });
}

function formOf(parts: [string, string | File][]): FormData {
  const form = new FormData();
  for (const [name, value] of parts) form.append(name, value);
  return form;
}

function expectOrder(events: Json[]): void {
  const problem = orderProblem(events);
  expect(problem === undefined, `stream order: ${problem}`);
}

type Turn = Json & { turnId: string; chatId: string; state: string; endedAt: string | null };

async function startChat(c: Client, message?: string): Promise<{ chatId: string; turn: Turn | null }> {
  const reply = await c.request("POST", "/chats", message === undefined ? {} : { message });
  expectStatus(reply, 201, "POST /chats");
  expectValid("StartChatResponse", reply.body, "POST /chats");
  const body = reply.body as Json;
  return { chatId: body.chatId as string, turn: (body.turn as Turn | null) ?? null };
}

async function sendTurn(c: Client, chatId: string, message: string): Promise<Turn> {
  const reply = await c.request("POST", `/chats/${seg(chatId)}/turns`, { message });
  expectStatus(reply, 202, `POST /chats/${seg(chatId)}/turns`);
  expectValid("TurnState", reply.body, `POST /chats/${seg(chatId)}/turns`);
  return reply.body as Turn;
}

async function readTurn(c: Client, chatId: string, turnId: string): Promise<Turn> {
  const reply = await c.request("GET", `/chats/${seg(chatId)}/turns/${seg(turnId)}`);
  expectStatus(reply, 200, `GET turn ${turnId}`);
  expectValid("TurnState", reply.body, `GET turn ${turnId}`);
  return reply.body as Turn;
}

/** Polls the turn until it reaches one of the states, or fails after the settle timeout. */
async function waitForState(c: Client, chatId: string, turnId: string, states: string[]): Promise<Turn> {
  const deadline = Date.now() + c.settleMs;
  let turn = await readTurn(c, chatId, turnId);
  while (!states.includes(turn.state)) {
    if (Date.now() >= deadline) {
      throw new Error(`turn ${turnId} did not reach ${states.join(" or ")} within ${c.settleMs} ms (state ${turn.state})`);
    }
    await sleep(50);
    turn = await readTurn(c, chatId, turnId);
  }
  return turn;
}

/** Retries an attempt until it succeeds, for a server that is restarting. */
async function settleUntil<T>(c: Client, label: string, attempt: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + c.settleMs;
  for (;;) {
    try {
      return await attempt();
    } catch (err) {
      if (Date.now() >= deadline) {
        throw new Error(`${label} did not answer within ${c.settleMs} ms: ${messageOf(err)}`, { cause: err });
      }
      await sleep(100);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Encodes an id for a URL path segment. Ids with `/`, `?` or `#` must not split or cut the path. */
function seg(id: string): string {
  return encodeURIComponent(id);
}

function streamPath(chatId: string, turnId: string): string {
  return `/chats/${seg(chatId)}/turns/${seg(turnId)}/stream`;
}

function lastOf<T>(items: T[]): T {
  return items[items.length - 1]!;
}

/** Reads a stream until a text event arrives, and returns the events read so far. */
async function readUntilText(stream: EventStream): Promise<Json[]> {
  const seen: Json[] = [];
  for (;;) {
    const event = await stream.next();
    expect(event !== undefined, "the stream closed before a text event");
    seen.push(event);
    if (event.type === "text") return seen;
  }
}

/**
 * The action event and the action_result must both carry the pendingAction id read before the
 * decision, and the action event must come before its action_result. A stream without the action
 * event fails.
 */
function expectActionIds(events: Json[], pendingId: string, label: string): void {
  const actionEvent = events.find((e) => e.type === "action");
  expect(actionEvent !== undefined, `${label}: the stream has no action event`);
  const result = events.find((e) => e.type === "action_result");
  expect(result !== undefined, `${label}: the stream has no action_result`);
  expect(
    actionEvent.id === pendingId,
    `${label}: action event id ${String(actionEvent.id)} does not match pendingAction id ${pendingId}`,
  );
  expect(
    result.id === pendingId,
    `${label}: action_result id ${String(result.id)} does not match pendingAction id ${pendingId}`,
  );
  expect(
    events.indexOf(actionEvent) < events.indexOf(result),
    `${label}: the action_result (line ${events.indexOf(result) + 1}) comes before its action event (line ${events.indexOf(actionEvent) + 1}), expected the action event first`,
  );
}

/** JSON with object keys sorted at every depth, so two events compare equal whatever their key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const parts = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** The D8 clean finish: the last event is done, and done has isError false. */
function expectCleanDone(events: Json[], label: string): void {
  const end = lastOf(events);
  expect(end.type === "done", `${label} ended with ${String(end.type)}, expected done`);
  expect(end.isError === false, `${label} ended with done isError ${String(end.isError)}, expected false`);
}

// ---------------------------------------------------------------- the checks

type CheckFn = (c: Client) => Promise<void>;

const checks: Record<(typeof CHECK_NAMES)[number], CheckFn> = {
  async start(c) {
    const bare = await c.request("POST", "/chats", {});
    expectStatus(bare, 201, "POST /chats {}");
    expectValid("StartChatResponse", bare.body, "POST /chats {}");
    expect((bare.body as Json).turn === null, "POST /chats {} should return turn null");

    const withMessage = await c.request("POST", "/chats", { message: "conformance:reply" });
    expectStatus(withMessage, 201, "POST /chats with a message");
    expectValid("StartChatResponse", withMessage.body, "POST /chats with a message");
    const turn = (withMessage.body as Json).turn as Turn | null;
    expect(turn !== null, "POST /chats with a message should return the first turn");
  },

  async "send-and-stream"(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:reply");
    expect(turn.state === "queued" || turn.state === "running", `send answered state ${turn.state}, expected non-terminal`);
    const stream = await c.openStream(streamPath(chatId, turn.turnId));
    const events = await readAll(stream);
    expect(events.length > 0, "the stream sent no events");
    expectOrder(events);
    expect(events.some((e) => e.type === "text"), "the stream has no text event between meta and done");
    expectCleanDone(events, "the stream");
    const ended = await waitForState(c, chatId, turn.turnId, ["done"]);
    expect(typeof ended.endedAt === "string", "a done turn has no endedAt");
  },

  async tool(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:tool");
    const events = await readAll(await c.openStream(streamPath(chatId, turn.turnId)));
    expectOrder(events);
    const toolIndex = events.findIndex((e) => e.type === "tool");
    expect(toolIndex >= 0, "the stream has no tool event");
    const toolId = events[toolIndex]!.id;
    const resultIndex = events.findIndex((e) => e.type === "tool_result" && e.id === toolId);
    expect(resultIndex >= 0, `no tool_result names the tool id ${String(toolId)}`);
    expect(
      toolIndex < resultIndex,
      `the tool_result (line ${resultIndex + 1}) comes before its tool event (line ${toolIndex + 1}), expected the tool event first`,
    );
    expectCleanDone(events, "the tool stream");
  },

  async "turn-in-progress"(c) {
    const { chatId } = await startChat(c);
    const slow = await sendTurn(c, chatId, "conformance:slow");
    try {
      const second = await c.request("POST", `/chats/${seg(chatId)}/turns`, { message: "conformance:reply" });
      expectError(second, 409, "turn_in_progress", "a second send during a running turn");
    } finally {
      await c.request("POST", `/chats/${seg(chatId)}/turns/${seg(slow.turnId)}/stop`, {}).catch(() => undefined);
    }
  },

  async stop(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:slow");
    const stream = await c.openStream(streamPath(chatId, turn.turnId));
    const before = await readUntilText(stream);
    const stopped = await c.request("POST", `/chats/${seg(chatId)}/turns/${seg(turn.turnId)}/stop`, {});
    expectStatus(stopped, 202, "POST stop");
    expectValid("TurnState", stopped.body, "POST stop");
    const rest = await readAll(stream);
    const events = [...before, ...rest];
    expectOrder(events);
    const end = lastOf(events);
    expect(end.type === "error" && end.code === "aborted", `the stream ended with ${JSON.stringify(end)}, expected error code aborted`);
    await waitForState(c, chatId, turn.turnId, ["stopped"]);
    const again = await c.request("POST", `/chats/${seg(chatId)}/turns/${seg(turn.turnId)}/stop`, {});
    expectError(again, 409, "no_turn_in_progress", "a second stop");
  },

  async reattach(c) {
    const { chatId } = await startChat(c);
    // Taken before the send. The duration is measured from here, because the turn may start as soon as the request arrives.
    const sentAt = performance.now();
    const sent = await c.request("POST", `/chats/${seg(chatId)}/turns`, { message: "conformance:slow" });
    // Taken when the 202 reply arrives. The send may take up to 1 s (the 1 s rule), so the first-events gap is measured from here.
    const repliedAt = performance.now();
    expectStatus(sent, 202, `POST /chats/${seg(chatId)}/turns`);
    expectValid("TurnState", sent.body, `POST /chats/${seg(chatId)}/turns`);
    const turn = sent.body as Turn;
    const path = streamPath(chatId, turn.turnId);
    try {
      const first = await c.openStream(path);
      const firstEvents = [await first.next(), await first.next()];
      const firstAt = performance.now();
      // The first stream is live from the send reply. A stream held back from the start fails here, because
      // the second stream opens after the turn ends and so has no live part to measure.
      expect(
        firstAt - repliedAt <= SLOW_MAX_GAP_MS,
        `the send reply and the first two events of the first stream are ${Math.round(firstAt - repliedAt)} ms apart (the limit is ${SLOW_MAX_GAP_MS} ms)`,
      );
      // Closed before the second stream opens, so its events are not buffered unread.
      first.close();
      const second = await c.openStream(path);
      const replayed = [await second.next(), await second.next()];
      expect(
        JSON.stringify(replayed) === JSON.stringify(firstEvents),
        `the second stream did not replay the first events: got ${JSON.stringify(replayed)}`,
      );
      // The live part starts here. next() stamps each event when the loop reaches it. The loop reads a
      // new chunk only when its buffer holds no full line, so a stamp is the arrival time of its chunk.
      const liveFrom = performance.now();

      // Every event after the replay is live. Read the turn to its natural end.
      const live: { event: Json; at: number }[] = [];
      for (;;) {
        const event = await second.next();
        if (event === undefined) break;
        live.push({ event, at: performance.now() });
      }
      expect(live.length > 0, "the second stream has no live events after the replay");
      const end = lastOf(live);
      expect(
        end.event.type === "done" && end.event.isError === false,
        `the live stream ended with ${JSON.stringify(end.event)}, expected done with isError false`,
      );
      const sequence = [...replayed, ...live.map((l) => l.event)];
      expect(sequence.every((e) => e !== undefined), "the second stream ended before its replay was read");
      expectOrder(sequence as Json[]);

      // Cadence: no gap above the limit between the replay end, the live texts and done. A stream
      // held back until the end fails at its first gap.
      const texts = live.filter((l) => l.event.type === "text").map((l) => l.at);
      expect(texts.length > 0, "the second stream has no live text event");
      const arrivals = [liveFrom, ...texts, end.at];
      const labels = [
        "the replay end",
        ...texts.map((_, k) => (k === 0 ? "the first live text" : `live text ${k + 1}`)),
        "done",
      ];
      for (let i = 1; i < arrivals.length; i += 1) {
        const gap = arrivals[i]! - arrivals[i - 1]!;
        expect(
          gap <= SLOW_MAX_GAP_MS,
          `${labels[i - 1]} and ${labels[i]} are ${Math.round(gap)} ms apart (the limit is ${SLOW_MAX_GAP_MS} ms)`,
        );
      }

      // Duration: done arrives at least SLOW_MIN_MS after the send request was made, not after its 202 reply.
      const elapsed = end.at - sentAt;
      expect(
        elapsed >= SLOW_MIN_MS,
        `done arrived ${Math.round(elapsed)} ms after the send request (at least ${SLOW_MIN_MS} ms expected)`,
      );
    } finally {
      // Ends the turn if a check above failed before it finished. On a finished turn this answers 409.
      await c.request("POST", `/chats/${seg(chatId)}/turns/${seg(turn.turnId)}/stop`, {}).catch(() => undefined);
    }
  },

  /**
   * The live stream, read to its end while the turn runs, is the reference. Once the turn is done,
   * a replay must send every one of those events in the same order.
   */
  async "replay-ended"(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:reply");
    const live = await readAll(await c.openStream(streamPath(chatId, turn.turnId)));
    expectOrder(live);
    await waitForState(c, chatId, turn.turnId, ["done"]);
    const events = await readAll(await c.openStream(streamPath(chatId, turn.turnId)));
    expectOrder(events);
    expect(events.some((e) => e.type === "text"), "the replay of a done conformance:reply turn has no text event");
    expectCleanDone(events, "the replay");
    expect(events.length === live.length, `the replay has ${events.length} events, the live stream had ${live.length}`);
    for (let i = 0; i < live.length; i++) {
      expect(
        canonical(events[i]) === canonical(live[i]),
        `the replay differs from the live stream at line ${i + 1}: live ${canonical(live[i])}, replay ${canonical(events[i])}`,
      );
    }
  },

  async fail(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:fail");
    const failed = await waitForState(c, chatId, turn.turnId, ["failed"]);
    expect((failed.error as Json | null)?.code === "exit", `failed turn error code is ${JSON.stringify(failed.error)}, expected exit`);
    const events = await readAll(await c.openStream(streamPath(chatId, turn.turnId)));
    expectOrder(events);
    const end = lastOf(events);
    expect(end.type === "error" && end.code === "exit", `the stream ended with ${JSON.stringify(end)}, expected error code exit`);
  },

  async retry(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:fail");
    await waitForState(c, chatId, turn.turnId, ["failed"]);
    const retried = await c.request("POST", `/chats/${seg(chatId)}/turns/${seg(turn.turnId)}/retry`, {});
    expectStatus(retried, 202, "POST retry of a failed turn");
    expectValid("TurnState", retried.body, "POST retry");
    const next = retried.body as Turn;
    expect(next.turnId !== turn.turnId, "the retry returned the same turnId");
    expect(next.message === "conformance:fail", `the retry has message ${String(next.message)}, expected the same message`);

    const done = await startChat(c);
    const reply = await sendTurn(c, done.chatId, "conformance:reply");
    await waitForState(c, done.chatId, reply.turnId, ["done"]);
    const refused = await c.request("POST", `/chats/${seg(done.chatId)}/turns/${seg(reply.turnId)}/retry`, {});
    expectError(refused, 409, "turn_not_retryable", "retry of a done turn");
  },

  async "action-apply"(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:action");
    const waiting = await waitForState(c, chatId, turn.turnId, ["awaiting_action"]);
    const action = waiting.pendingAction as Json | null;
    expect(action !== null, "awaiting_action turn has no pendingAction");
    const decided = await c.request("POST", `/chats/${seg(chatId)}/turns/${seg(turn.turnId)}/actions/${seg(String(action.id))}`, {
      decision: "apply",
    });
    expectStatus(decided, 202, "POST action apply");
    expectValid("TurnState", decided.body, "POST action apply");
    const events = await readAll(await c.openStream(streamPath(chatId, turn.turnId)));
    expectOrder(events);
    const result = events.find((e) => e.type === "action_result");
    expect(result !== undefined && result.decision === "apply", "the stream has no action_result with decision apply");
    const after = events.slice(events.indexOf(result!) + 1).map((e) => String(e.type));
    expect(after.includes("text") && lastOf(after) === "done", `after action_result the events are ${after.join(", ")}, expected text then done`);
    expectCleanDone(events, "the apply stream");
    expectActionIds(events, String((waiting.pendingAction as Json).id), "the apply stream");
    await waitForState(c, chatId, turn.turnId, ["done"]);
  },

  async "action-deny"(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:action");
    const waiting = await waitForState(c, chatId, turn.turnId, ["awaiting_action"]);
    const actionPath = `/chats/${seg(chatId)}/turns/${seg(turn.turnId)}/actions/${seg(String((waiting.pendingAction as Json).id))}`;
    const denied = await c.request("POST", actionPath, { decision: "deny" });
    expectStatus(denied, 202, "POST action deny");
    expectValid("TurnState", denied.body, "POST action deny");
    const events = await readAll(await c.openStream(streamPath(chatId, turn.turnId)));
    expectOrder(events);
    const result = events.find((e) => e.type === "action_result");
    expect(result !== undefined && result.decision === "deny", "the stream has no action_result with decision deny");
    const next = events[events.indexOf(result!) + 1];
    expect(next?.type === "done", `after the deny action_result the next event is ${String(next?.type)}, expected done`);
    expectCleanDone(events, "the deny stream");
    expectActionIds(events, String((waiting.pendingAction as Json).id), "the deny stream");
    const second = await c.request("POST", actionPath, { decision: "deny" });
    expectError(second, 409, "action_not_pending", "a second decision");
  },

  async "read-chat"(c) {
    const empty = await startChat(c);
    const none = await c.request("GET", `/chats/${seg(empty.chatId)}`);
    expectStatus(none, 200, "GET chat with no turns");
    expectValid("ChatState", none.body, "GET chat with no turns");
    expect((none.body as Json).latestTurn === null, "a chat with no turns should have latestTurn null");

    const { chatId } = await startChat(c);
    const first = await sendTurn(c, chatId, "conformance:reply");
    await waitForState(c, chatId, first.turnId, ["done"]);
    const second = await sendTurn(c, chatId, "conformance:reply");
    const latest = await c.request("GET", `/chats/${seg(chatId)}`);
    expectStatus(latest, 200, "GET chat");
    expectValid("ChatState", latest.body, "GET chat");
    const latestTurn = (latest.body as Json).latestTurn as Turn | null;
    expect(latestTurn?.turnId === second.turnId, `latestTurn is ${String(latestTurn?.turnId)}, expected ${second.turnId}`);
  },

  async errors(c) {
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:reply");

    expectError(await c.request("GET", "/chats/no-such-chat"), 404, "not_found", "GET unknown chat");
    expectError(
      await c.request("GET", `/chats/${seg(chatId)}/turns/no-such-turn`),
      404,
      "not_found",
      "GET unknown turn",
    );
    expectError(
      await c.request("GET", `/chats/${seg(chatId)}/turns/no-such-turn/stream`),
      404,
      "not_found",
      "stream of unknown turn",
    );
    // A fresh chat with no turn, so the reply to the empty message does not depend on the 400 vs 409 order.
    const idle = await startChat(c);
    expectError(
      await c.request("POST", `/chats/${seg(idle.chatId)}/turns`, { message: "" }),
      400,
      "invalid_request",
      "send with an empty message",
    );
    expectError(
      await c.request("POST", "/chats/no-such-chat/turns", { message: "hi" }),
      404,
      "not_found",
      "send to unknown chat",
    );
    // The contract allows either code for an action id the turn never issued.
    const unknownAction = await c.request(
      "POST",
      `/chats/${seg(chatId)}/turns/${seg(turn.turnId)}/actions/no-such-action`,
      { decision: "apply" },
    );
    const code = (unknownAction.body as Json | undefined)?.code;
    expect(
      (unknownAction.status === 404 && code === "not_found") || (unknownAction.status === 409 && code === "action_not_pending"),
      `decision on unknown action answered ${unknownAction.status} ${JSON.stringify(unknownAction.body)}, expected 404 not_found or 409 action_not_pending`,
    );
    expectValid("ErrorResponse", unknownAction.body, "decision on unknown action");
    await waitForState(c, chatId, turn.turnId, ["done"]);
  },

  async attachments(c) {
    // Each step has its own chat. Step 1 is the accepted send, steps 2 to 5 each break one rule (D10).
    const { chatId } = await startChat(c);
    const sent = await c.requestForm(
      `/chats/${seg(chatId)}/turns`,
      formOf([
        ["message", "conformance:reply"],
        ["attachments", testImage("image/png", 1024, "a.png")],
        ["attachments", testImage("image/jpeg", 1024, "b.jpg")],
        ["attachments", testImage("image/gif", 1024, "c.gif")],
        ["attachments", testImage("image/webp", ATTACHMENT_MAX_BYTES, "d.webp")],
      ]),
    );
    expectStatus(sent, 202, "multipart send of four images");
    expectValid("TurnState", sent.body, "multipart send of four images");
    const turn = sent.body as Turn;
    expect((sent.body as Json).message === "conformance:reply", "multipart send answered another message");
    const events = await readAll(await c.openStream(streamPath(chatId, turn.turnId)));
    expectOrder(events);
    expectCleanDone(events, "the stream of the multipart turn");

    const breaches: { label: string; parts: [string, string | File][] }[] = [
      {
        label: "five images",
        parts: [
          ["message", "conformance:reply"],
          ...Array.from({ length: 5 }, (_, i) => ["attachments", testImage("image/png", 1024, `${i}.png`)] as [string, File]),
        ],
      },
      {
        label: "a text/plain part",
        parts: [
          ["message", "conformance:reply"],
          ["attachments", new File(["hello"], "note.txt", { type: "text/plain" })],
        ],
      },
      {
        label: "an image one byte over the limit",
        parts: [
          ["message", "conformance:reply"],
          ["attachments", testImage("image/png", ATTACHMENT_MAX_BYTES + 1, "big.png")],
        ],
      },
      {
        label: "an empty message",
        parts: [
          ["message", ""],
          ["attachments", testImage("image/png", 1024, "a.png")],
        ],
      },
    ];
    for (const { label, parts } of breaches) {
      const { chatId: idle } = await startChat(c);
      const reply = await c.requestForm(`/chats/${seg(idle)}/turns`, formOf(parts));
      expectError(reply, 400, "invalid_request", `multipart send with ${label}`);
    }
  },

  async restart(c) {
    // Reached only when a restart hook is given. runCheck skips it otherwise.
    const restart = c.restart;
    if (!restart) throw new Error("no restart hook");
    const { chatId } = await startChat(c);
    const turn = await sendTurn(c, chatId, "conformance:slow");
    const path = streamPath(chatId, turn.turnId);
    const before = await c.openStream(path);
    await readUntilText(before);
    await restart();
    const state = await settleUntil(c, `GET chat ${chatId} after restart`, async () => {
      const reply = await c.request("GET", `/chats/${seg(chatId)}`);
      expectStatus(reply, 200, `GET chat ${chatId} after restart`);
      expectValid("ChatState", reply.body, `GET chat ${chatId} after restart`);
      return reply.body as Json;
    });
    expect(state.chatId === chatId, "the chat after restart has another chatId");
    const readBack = await settleUntil(c, `GET turn ${turn.turnId} after restart`, () =>
      readTurn(c, chatId, turn.turnId),
    );
    expect(readBack.turnId === turn.turnId, "the turn after restart has another turnId");
    const events = await settleUntil(c, `stream of turn ${turn.turnId} after restart`, async () => {
      const stream = await c.openStream(path);
      return readAll(stream);
    });
    expect(events.length > 0 && isTerminal(lastOf(events)), "the stream after restart does not end with a terminal event");
    expectOrder(events);
  },
};

/** Runs every D9 check against the backend at `baseUrl`. Never throws. */
export async function runConformance(options: ConformanceOptions): Promise<CheckResult[]> {
  const settleMs = options.settleTimeoutMs ?? 10000;
  const c = new Client(options.baseUrl.replace(/\/+$/, ""), settleMs, options.restart, options.attachments === true);
  const results: CheckResult[] = [];
  for (const name of CHECK_NAMES) {
    results.push(await runCheck(c, name));
  }
  return results;
}

async function runCheck(c: Client, name: (typeof CHECK_NAMES)[number]): Promise<CheckResult> {
  if (name === "restart" && !c.restart) {
    return { name, status: "skip", detail: "no restart hook (pass --restart-cmd to run it)" };
  }
  if (name === "attachments" && !c.attachments) {
    return { name, status: "skip", detail: "attachments not requested (pass --attachments to run it)" };
  }
  const mark = c.violations.length;
  try {
    await checks[name](c);
  } catch (err) {
    return { name, status: "fail", detail: messageOf(err) };
  } finally {
    c.closeStreams();
  }
  const late = c.violations.slice(mark);
  if (late.length > 0) return { name, status: "fail", detail: late.join("; ") };
  return { name, status: "pass" };
}
