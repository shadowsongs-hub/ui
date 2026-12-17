/**
 * Reference stub backend for the chat turn contract (packages/chat-contract/chat-turn.openapi.json, D10).
 *
 * An in-memory `node:http` server. It depends on nothing but Node. Scripted scenarios are chosen
 * by the message text `conformance:<scenario>` (D8). `faults` turn on one breach at a time for the
 * negative tests and are off by default. Test use only.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type TurnStateValue = "queued" | "running" | "awaiting_action" | "done" | "failed" | "stopped";

export interface StubAction {
  id: string;
  name: string;
  summary: string;
}

export interface StubTurnError {
  code: string;
  message: string;
}

/** One NDJSON line of a turn's log. */
export type StubEvent = { type: string } & Record<string, unknown>;

export interface StubTurn {
  turnId: string;
  chatId: string;
  message: string;
  state: TurnStateValue;
  createdAt: string;
  endedAt: string | null;
  pendingAction: StubAction | null;
  error: StubTurnError | null;
  /** Every action id this turn has issued, so an unknown id can be told from a stale one. */
  actionIds: string[];
  log: StubEvent[];
  listeners: Set<() => void>;
  timers: Set<NodeJS.Timeout>;
}

export interface StubChat {
  chatId: string;
  turnIds: string[];
}

export interface StubStore {
  chats: Map<string, StubChat>;
  turns: Map<string, StubTurn>;
  nextId: number;
}

export interface StubFaults {
  /** GET /chats/{chatId} answers after 1.5 s. */
  slowRoute?: boolean;
  /** Error bodies use FastAPI's `{ detail: { code, reason } }` shape. */
  detailErrorShape?: boolean;
  /** Streams never send the terminal event (done or error). */
  noTerminalEvent?: boolean;
  /** Stop does not end the turn. */
  stopIgnored?: boolean;
  /** A stream sends only events that happen after it connects. */
  noReplay?: boolean;
  /** A stream that connects after the turn is terminal skips the first text event. */
  partialReplay?: boolean;
  /**
   * The `reply` scenario sends `meta` then `done` with `isError: true`, with no `text`. The `tool`
   * scenario's `done` has `isError: true`. The turn state stays `done`, so only the events break D8.
   */
  badScenarioEvents?: boolean;
  /** The `slow` scenario sends 5 texts then done (about 1 s), so it is too short to meet D8. */
  shortSlow?: boolean;
  /** The `action` scenario moves to awaiting_action with pendingAction set, but never emits the action event. */
  dropActionEvent?: boolean;
  /**
   * Live `slow` streams write nothing until the turn is terminal, then write every unsent event at
   * once. Events logged at connect are still written at once on connect.
   */
  bufferedSlow?: boolean;
  /** A decision inserts its action_result before the action event in the log. */
  actionResultFirst?: boolean;
  /** The `slow` scenario sends its first text before meta (text, meta, text, ...). Same timing otherwise. */
  slowMetaLate?: boolean;
  /** Send checks for an open turn (409) before it validates the body (400). The contract does not order them. */
  conflictBeforeValidation?: boolean;
  /** After a deny, the action scenario sends a text before done. */
  denyTextBeforeDone?: boolean;
  /** The `tool` scenario sends tool_result before its tool event (same id). */
  toolResultFirst?: boolean;
  /**
   * Not a fault: the send route creates and starts the turn at once, then waits this many ms before
   * it writes the 202 reply. Off by default (0). A clean stub with a reply under 1 s still conforms.
   */
  slowSendMs?: number;
  /**
   * sendTurn's multipart attachments skip the type, size and count rules, so a
   * text/plain or oversize part is accepted. An `attachments` run against it fails. Test use only.
   */
  acceptAnyAttachment?: boolean;
}

export interface StubOptions {
  port?: number;
  store?: StubStore;
  faults?: StubFaults;
  /** Prefixed to every chat, turn and action id. Default empty. Tests use it to put reserved characters in ids. */
  idPrefix?: string;
}

export interface StubHandle {
  url: string;
  store: StubStore;
  close(): Promise<void>;
}

/** The scenario delay between scripted events. */
const TICK_MS = 30;
/** Interval between `slow` text events. The contract allows up to 500 ms. */
const SLOW_INTERVAL_MS = 200;
const SLOW_TEXT_COUNT = 26; // first text at 60 ms, then 25 × 200 ms: done at 5060 ms, over D8's 5 s
const SHORT_SLOW_TEXT_COUNT = 5; // the shortSlow fault: 5 × 200 ms = 1 s
const SLOW_ROUTE_DELAY_MS = 1500;

const TERMINAL_STATES: readonly TurnStateValue[] = ["done", "failed", "stopped"];

export function createStore(): StubStore {
  return { chats: new Map(), turns: new Map(), nextId: 1 };
}

/** Starts the stub on 127.0.0.1. Restarting is `close()` and then `startStub({ store, port })`. */
export async function startStub(options: StubOptions = {}): Promise<StubHandle> {
  const store = options.store ?? createStore();
  const faults: StubFaults = { ...options.faults };
  const streams = new Set<StreamReader>();
  const idPrefix = options.idPrefix ?? "";
  const server = createServer((req, res) => {
    void handleRequest({ store, faults, streams, idPrefix }, req, res);
  });

  // A restart: every turn the previous server left running is lost.
  for (const turn of store.turns.values()) {
    if (!TERMINAL_STATES.includes(turn.state)) {
      finish(turn, "failed", {
        type: "error",
        message: "The server restarted before the turn finished.",
        code: "interrupted",
      });
    }
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    store,
    close: () => closeServer(server, store, streams),
  };
}

interface Ctx {
  store: StubStore;
  faults: StubFaults;
  streams: Set<StreamReader>;
  idPrefix: string;
}

interface StreamReader {
  res: ServerResponse;
  turn: StubTurn;
  pos: number;
  /** The log length when the reader connected: the events a reader gets on connect. */
  connectedAt: number;
  /** The turn was already terminal when the reader connected. */
  connectedTerminal: boolean;
  /** The partialReplay fault has skipped this reader's first text event. */
  skippedText: boolean;
  listener: () => void;
}

async function closeServer(server: Server, store: StubStore, streams: Set<StreamReader>): Promise<void> {
  for (const turn of store.turns.values()) clearTurnTimers(turn);
  for (const reader of [...streams]) endReader(reader, streams);
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

// ---------------------------------------------------------------- turn lifecycle

function now(): string {
  return new Date().toISOString();
}

function clearTurnTimers(turn: StubTurn): void {
  for (const timer of turn.timers) clearTimeout(timer);
  turn.timers.clear();
}

function later(turn: StubTurn, ms: number, fn: () => void): void {
  const timer = setTimeout(() => {
    turn.timers.delete(timer);
    if (!TERMINAL_STATES.includes(turn.state)) fn();
  }, ms);
  turn.timers.add(timer);
}

function notify(turn: StubTurn): void {
  for (const listener of [...turn.listeners]) listener();
}

function emit(turn: StubTurn, event: StubEvent): void {
  turn.log.push(event);
  notify(turn);
}

/** Moves a turn to a terminal state and appends its terminal event. */
function finish(turn: StubTurn, state: TurnStateValue, terminal: StubEvent): void {
  clearTurnTimers(turn);
  const code = typeof terminal.code === "string" ? terminal.code : "";
  turn.state = state;
  turn.endedAt = now();
  turn.pendingAction = null;
  turn.error =
    state === "failed" ? { code, message: String(terminal.message ?? "") } : null;
  turn.log.push(terminal);
  notify(turn);
}

function createTurn(ctx: Ctx, chat: StubChat, message: string): StubTurn {
  const turn: StubTurn = {
    turnId: `${ctx.idPrefix}turn-${ctx.store.nextId++}`,
    chatId: chat.chatId,
    message,
    state: "running",
    createdAt: now(),
    endedAt: null,
    pendingAction: null,
    error: null,
    actionIds: [],
    log: [],
    listeners: new Set(),
    timers: new Set(),
  };
  ctx.store.turns.set(turn.turnId, turn);
  chat.turnIds.push(turn.turnId);
  runScenario(turn, scenarioOf(message), ctx.idPrefix, ctx.faults);
  return turn;
}

function scenarioOf(message: string): string {
  return message.startsWith("conformance:") ? message.slice("conformance:".length) : "reply";
}

/** Scripted scenarios (D8). Any unknown scenario plays the `reply` events. */
function runScenario(turn: StubTurn, scenario: string, idPrefix: string, faults: StubFaults): void {
  const sessionId = `stub-${turn.turnId}`;
  switch (scenario) {
    case "tool": {
      const isError = faults.badScenarioEvents === true;
      later(turn, TICK_MS, () => emit(turn, { type: "meta", model: "conformance-stub" }));
      const toolEvent = (): void => emit(turn, { type: "tool", id: "tool-1", name: "Read", path: "docs/readme.md" });
      const resultEvent = (): void => emit(turn, { type: "tool_result", id: "tool-1", isError: false });
      // toolResultFirst: the result goes out at TICK_MS * 2 and the tool event at TICK_MS * 3.
      later(turn, TICK_MS * 2, faults.toolResultFirst ? resultEvent : toolEvent);
      later(turn, TICK_MS * 3, faults.toolResultFirst ? toolEvent : resultEvent);
      later(turn, TICK_MS * 4, () =>
        finish(turn, "done", { type: "done", sessionId, result: "Read the file.", isError }),
      );
      return;
    }
    case "slow": {
      const textCount = faults.shortSlow ? SHORT_SLOW_TEXT_COUNT : SLOW_TEXT_COUNT;
      const sendMeta = (): void => emit(turn, { type: "meta", model: "conformance-stub" });
      // slowMetaLate: the first text goes out at TICK_MS and meta at TICK_MS * 2, so the texts keep their timing.
      if (faults.slowMetaLate) {
        later(turn, TICK_MS * 2, sendMeta);
      } else {
        later(turn, TICK_MS, sendMeta);
      }
      let count = 0;
      const step = (): void => {
        count += 1;
        emit(turn, { type: "text", text: `chunk ${count} ` });
        if (count >= textCount) {
          finish(turn, "done", { type: "done", sessionId, result: "slow reply", isError: false });
        } else {
          later(turn, SLOW_INTERVAL_MS, step);
        }
      };
      later(turn, faults.slowMetaLate ? TICK_MS : TICK_MS * 2, step);
      return;
    }
    case "action":
      later(turn, TICK_MS, () => emit(turn, { type: "meta", model: "conformance-stub" }));
      later(turn, TICK_MS * 2, () => {
        const action: StubAction = {
          id: `${idPrefix}act-${turn.actionIds.length + 1}`,
          name: "Write file",
          summary: "Write notes.md",
        };
        turn.actionIds.push(action.id);
        turn.pendingAction = action;
        turn.state = "awaiting_action";
        if (faults.dropActionEvent) {
          notify(turn);
          return;
        }
        emit(turn, { type: "action", id: action.id, name: action.name, summary: action.summary });
      });
      return;
    case "fail":
      later(turn, TICK_MS, () => emit(turn, { type: "meta", model: "conformance-stub" }));
      later(turn, TICK_MS * 2, () =>
        finish(turn, "failed", {
          type: "error",
          message: "agent exited with code 1",
          code: "exit",
        }),
      );
      return;
    case "reply":
    default:
      if (faults.badScenarioEvents) {
        later(turn, TICK_MS, () => emit(turn, { type: "meta", model: "conformance-stub" }));
        later(turn, TICK_MS * 2, () =>
          finish(turn, "done", { type: "done", sessionId, result: "Hello from the stub.", isError: true }),
        );
        return;
      }
      later(turn, TICK_MS, () => emit(turn, { type: "meta", model: "conformance-stub" }));
      later(turn, TICK_MS * 2, () => emit(turn, { type: "text", text: "Hello " }));
      later(turn, TICK_MS * 3, () => emit(turn, { type: "text", text: "from the stub." }));
      later(turn, TICK_MS * 4, () =>
        finish(turn, "done", { type: "done", sessionId, result: "Hello from the stub.", isError: false }),
      );
  }
}

/**
 * Logs the action_result. With the actionResultFirst fault it goes in front of the action event.
 * Readers past the action event keep their place, so they do not resend it.
 */
function logActionResult(ctx: Ctx, turn: StubTurn, result: StubEvent): void {
  const at = turn.log.findIndex((e) => e.type === "action" && e.id === result.id);
  if (!ctx.faults.actionResultFirst || at < 0) {
    emit(turn, result);
    return;
  }
  turn.log.splice(at, 0, result);
  for (const reader of ctx.streams) {
    if (reader.turn === turn && reader.pos > at) reader.pos += 1;
  }
  notify(turn);
}

/** Continues an action's scenario after a decision. */
function resumeAfterDecision(ctx: Ctx, turn: StubTurn, actionId: string, decision: "apply" | "deny"): void {
  turn.state = "running";
  turn.pendingAction = null;
  logActionResult(ctx, turn, { type: "action_result", id: actionId, decision });
  const sessionId = `stub-${turn.turnId}`;
  if (decision === "apply") {
    later(turn, TICK_MS, () => emit(turn, { type: "text", text: "Applied." }));
    later(turn, TICK_MS * 2, () =>
      finish(turn, "done", { type: "done", sessionId, result: "Applied.", isError: false }),
    );
  } else if (ctx.faults.denyTextBeforeDone) {
    later(turn, TICK_MS, () => emit(turn, { type: "text", text: "Denied." }));
    later(turn, TICK_MS * 2, () =>
      finish(turn, "done", { type: "done", sessionId, result: "Denied.", isError: false }),
    );
  } else {
    later(turn, TICK_MS, () =>
      finish(turn, "done", { type: "done", sessionId, result: "Denied.", isError: false }),
    );
  }
}

function turnState(turn: StubTurn): Record<string, unknown> {
  return {
    turnId: turn.turnId,
    chatId: turn.chatId,
    state: turn.state,
    message: turn.message,
    createdAt: turn.createdAt,
    endedAt: turn.endedAt,
    pendingAction: turn.pendingAction,
    error: turn.error,
  };
}

function isTerminalEvent(event: StubEvent): boolean {
  return event.type === "done" || event.type === "error";
}

// ---------------------------------------------------------------- HTTP

async function handleRequest(ctx: Ctx, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://stub.example");
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const method = req.method ?? "GET";

  try {
    if (method === "POST" && parts.length === 1 && parts[0] === "chats") {
      await startChat(ctx, req, res);
      return;
    }
    if (method === "GET" && parts.length === 2 && parts[0] === "chats") {
      await readChat(ctx, res, parts[1]!);
      return;
    }
    if (parts[0] !== "chats" || parts[2] !== "turns") {
      sendError(ctx, res, 404, "not_found", "no such route");
      return;
    }
    const chatId = parts[1]!;
    if (method === "POST" && parts.length === 3) {
      await sendTurn(ctx, req, res, chatId);
      return;
    }
    const turnId = parts[3];
    if (turnId === undefined) {
      sendError(ctx, res, 404, "not_found", "no such route");
      return;
    }
    if (method === "GET" && parts.length === 4) {
      readTurn(ctx, res, chatId, turnId);
      return;
    }
    if (method === "GET" && parts.length === 5 && parts[4] === "stream") {
      openStream(ctx, res, chatId, turnId);
      return;
    }
    if (method === "POST" && parts.length === 5 && parts[4] === "stop") {
      stopTurn(ctx, res, chatId, turnId);
      return;
    }
    if (method === "POST" && parts.length === 5 && parts[4] === "retry") {
      retryTurn(ctx, res, chatId, turnId);
      return;
    }
    if (method === "POST" && parts.length === 6 && parts[4] === "actions") {
      await decideAction(ctx, req, res, chatId, turnId, parts[5]!);
      return;
    }
    sendError(ctx, res, 404, "not_found", "no such route");
  } catch (err) {
    if (!res.headersSent) sendError(ctx, res, 500, "internal", String(err));
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function sendError(ctx: Ctx, res: ServerResponse, status: number, code: string, message: string): void {
  if (ctx.faults.detailErrorShape) {
    sendJson(res, status, { detail: { code, reason: message } });
    return;
  }
  sendJson(res, status, { error: message, code });
}

async function readRaw(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const text = (await readRaw(req)).toString("utf8");
  if (text.trim() === "") return {};
  return JSON.parse(text) as unknown;
}

/** Parses the body as an object, or answers 400 and returns undefined. */
async function parseBody(
  ctx: Ctx,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<Record<string, unknown> | undefined> {
  let body: unknown;
  try {
    body = await readBody(req);
  } catch {
    sendError(ctx, res, 400, "invalid_request", "the body is not valid JSON");
    return undefined;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    sendError(ctx, res, 400, "invalid_request", "the body must be a JSON object");
    return undefined;
  }
  return body as Record<string, unknown>;
}

function hasOnlyKeys(body: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(body).every((key) => keys.includes(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

async function startChat(ctx: Ctx, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody(ctx, req, res);
  if (body === undefined) return;
  if (!hasOnlyKeys(body, ["message"]) || (body.message !== undefined && !isNonEmptyString(body.message))) {
    sendError(ctx, res, 400, "invalid_request", "message must be a non-empty string");
    return;
  }
  const chat: StubChat = { chatId: `${ctx.idPrefix}chat-${ctx.store.nextId++}`, turnIds: [] };
  ctx.store.chats.set(chat.chatId, chat);
  const turn = isNonEmptyString(body.message) ? createTurn(ctx, chat, body.message) : null;
  sendJson(res, 201, { chatId: chat.chatId, turn: turn ? turnState(turn) : null });
}

async function readChat(ctx: Ctx, res: ServerResponse, chatId: string): Promise<void> {
  if (ctx.faults.slowRoute) await new Promise((resolve) => setTimeout(resolve, SLOW_ROUTE_DELAY_MS));
  const chat = ctx.store.chats.get(chatId);
  if (!chat) {
    sendError(ctx, res, 404, "not_found", "no such chat");
    return;
  }
  const latest = latestTurn(ctx, chat);
  sendJson(res, 200, { chatId: chat.chatId, latestTurn: latest ? turnState(latest) : null });
}

function latestTurn(ctx: Ctx, chat: StubChat): StubTurn | undefined {
  const id = chat.turnIds[chat.turnIds.length - 1];
  return id === undefined ? undefined : ctx.store.turns.get(id);
}

function findTurn(ctx: Ctx, chatId: string, turnId: string): { chat: StubChat; turn: StubTurn } | undefined {
  const chat = ctx.store.chats.get(chatId);
  const turn = ctx.store.turns.get(turnId);
  if (!chat || !turn || turn.chatId !== chat.chatId) return undefined;
  return { chat, turn };
}

function chatHasOpenTurn(ctx: Ctx, chat: StubChat): boolean {
  return chat.turnIds.some((id) => {
    const turn = ctx.store.turns.get(id);
    return turn !== undefined && !TERMINAL_STATES.includes(turn.state);
  });
}

const MULTIPART = "multipart/form-data";
const ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const ATTACHMENT_MAX_BYTES = 10_485_760;
const ATTACHMENT_MAX_COUNT = 4;
const SEND_FORM_FIELDS = ["message", "messageId", "attachments"];

/** The message text of a valid send body, or undefined after a 400 has been sent. */
type SendMessage = { message: string };

async function sendTurn(ctx: Ctx, req: IncomingMessage, res: ServerResponse, chatId: string): Promise<void> {
  const chat = ctx.store.chats.get(chatId);
  if (!chat) {
    sendError(ctx, res, 404, "not_found", "no such chat");
    return;
  }
  if (ctx.faults.conflictBeforeValidation && chatHasOpenTurn(ctx, chat)) {
    await readBody(req).catch(() => undefined);
    sendError(ctx, res, 409, "turn_in_progress", "a turn of this chat is still running");
    return;
  }
  const send = await parseSend(ctx, req, res);
  if (send === undefined) return;
  if (chatHasOpenTurn(ctx, chat)) {
    sendError(ctx, res, 409, "turn_in_progress", "a turn of this chat is still running");
    return;
  }
  const turn = createTurn(ctx, chat, send.message);
  if (ctx.faults.slowSendMs) await new Promise((resolve) => setTimeout(resolve, ctx.faults.slowSendMs));
  sendJson(res, 202, turnState(turn));
}

/** Reads a send body as JSON or multipart by its content-type, or answers 400 and returns undefined. */
async function parseSend(ctx: Ctx, req: IncomingMessage, res: ServerResponse): Promise<SendMessage | undefined> {
  const contentType = req.headers["content-type"] ?? "";
  if (contentType.startsWith(MULTIPART)) return parseSendForm(ctx, req, res, contentType);
  const body = await parseBody(ctx, req, res);
  if (body === undefined) return undefined;
  if (
    !hasOnlyKeys(body, ["message", "messageId"]) ||
    !isNonEmptyString(body.message) ||
    (body.messageId !== undefined && typeof body.messageId !== "string")
  ) {
    sendError(ctx, res, 400, "invalid_request", "message must be a non-empty string");
    return undefined;
  }
  return { message: body.message };
}

/** The D10 rules for a multipart send: fields, message, attachments by type, size and count. */
async function parseSendForm(
  ctx: Ctx,
  req: IncomingMessage,
  res: ServerResponse,
  contentType: string,
): Promise<SendMessage | undefined> {
  const fail = (reason: string): undefined => {
    sendError(ctx, res, 400, "invalid_request", reason);
    return undefined;
  };
  let form: FormData;
  try {
    const raw = await readRaw(req);
    form = await new Request("http://stub.invalid/", {
      method: "POST",
      headers: { "content-type": contentType },
      body: new Uint8Array(raw),
    }).formData();
  } catch {
    return fail("the body is not valid multipart/form-data");
  }
  if (Array.from(new Set(form.keys())).some((key) => !SEND_FORM_FIELDS.includes(key))) {
    return fail(`the form has a field other than ${SEND_FORM_FIELDS.join(", ")}`);
  }
  const message = form.getAll("message");
  if (message.length !== 1 || typeof message[0] !== "string" || message[0] === "") {
    return fail("message must be a non-empty string");
  }
  const messageId = form.getAll("messageId");
  if (messageId.length > 1 || messageId.some((value) => typeof value !== "string")) {
    return fail("messageId must be a string");
  }
  const attachments = form.getAll("attachments");
  if (attachments.some((value) => !(value instanceof File) || value.name === "")) {
    return fail("each attachments part must be a file with a filename");
  }
  if (!ctx.faults.acceptAnyAttachment) {
    if (attachments.length > ATTACHMENT_MAX_COUNT) return fail("at most 4 attachments per message");
    for (const file of attachments as File[]) {
      if (!ATTACHMENT_TYPES.includes(file.type)) return fail(`attachment type ${file.type} is not an allowed image type`);
      if (file.size > ATTACHMENT_MAX_BYTES) return fail("each attachment must be at most 10485760 bytes");
    }
  }
  return { message: message[0] };
}

function readTurn(ctx: Ctx, res: ServerResponse, chatId: string, turnId: string): void {
  const found = findTurn(ctx, chatId, turnId);
  if (!found) {
    sendError(ctx, res, 404, "not_found", "no such turn");
    return;
  }
  sendJson(res, 200, turnState(found.turn));
}

function openStream(ctx: Ctx, res: ServerResponse, chatId: string, turnId: string): void {
  const found = findTurn(ctx, chatId, turnId);
  if (!found) {
    sendError(ctx, res, 404, "not_found", "no such turn");
    return;
  }
  const { turn } = found;
  res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-cache" });
  res.flushHeaders();
  const reader: StreamReader = {
    res,
    turn,
    pos: ctx.faults.noReplay ? turn.log.length : 0,
    connectedAt: turn.log.length,
    connectedTerminal: TERMINAL_STATES.includes(turn.state),
    skippedText: false,
    listener: () => pump(ctx, reader),
  };
  ctx.streams.add(reader);
  turn.listeners.add(reader.listener);
  res.on("close", () => endReader(reader, ctx.streams));
  pump(ctx, reader);
}

/** Writes the events the reader has not sent yet, and ends the response when the turn is over. */
function pump(ctx: Ctx, reader: StreamReader): void {
  const { turn, res } = reader;
  // bufferedSlow: a live slow turn writes nothing past the events logged at connect until it is terminal.
  const held =
    ctx.faults.bufferedSlow === true && scenarioOf(turn.message) === "slow" && !TERMINAL_STATES.includes(turn.state);
  const limit = held ? reader.connectedAt : turn.log.length;
  while (reader.pos < limit) {
    const event = turn.log[reader.pos]!;
    reader.pos += 1;
    if (ctx.faults.noTerminalEvent && isTerminalEvent(event)) continue;
    if (ctx.faults.partialReplay && reader.connectedTerminal && !reader.skippedText && event.type === "text") {
      reader.skippedText = true;
      continue;
    }
    res.write(`${JSON.stringify(event)}\n`);
    if (isTerminalEvent(event)) {
      endReader(reader, ctx.streams);
      return;
    }
  }
  // A finished turn has nothing left to send, so its stream closes even when replay is off.
  if (TERMINAL_STATES.includes(turn.state) && reader.pos >= turn.log.length) {
    endReader(reader, ctx.streams);
  }
}

function endReader(reader: StreamReader, streams: Set<StreamReader>): void {
  reader.turn.listeners.delete(reader.listener);
  streams.delete(reader);
  if (!reader.res.writableEnded) reader.res.end();
}

function stopTurn(ctx: Ctx, res: ServerResponse, chatId: string, turnId: string): void {
  const found = findTurn(ctx, chatId, turnId);
  if (!found) {
    sendError(ctx, res, 404, "not_found", "no such turn");
    return;
  }
  const { turn } = found;
  if (TERMINAL_STATES.includes(turn.state)) {
    sendError(ctx, res, 409, "no_turn_in_progress", "the turn has already ended");
    return;
  }
  if (!ctx.faults.stopIgnored) {
    finish(turn, "stopped", { type: "error", message: "stopped by the client", code: "aborted" });
  }
  sendJson(res, 202, turnState(turn));
}

function retryTurn(ctx: Ctx, res: ServerResponse, chatId: string, turnId: string): void {
  const found = findTurn(ctx, chatId, turnId);
  if (!found) {
    sendError(ctx, res, 404, "not_found", "no such turn");
    return;
  }
  const { chat, turn } = found;
  if (chatHasOpenTurn(ctx, chat)) {
    sendError(ctx, res, 409, "turn_in_progress", "a turn of this chat is still running");
    return;
  }
  const latest = latestTurn(ctx, chat);
  if (latest?.turnId !== turn.turnId || (turn.state !== "failed" && turn.state !== "stopped")) {
    sendError(ctx, res, 409, "turn_not_retryable", "only the latest failed or stopped turn can be retried");
    return;
  }
  const next = createTurn(ctx, chat, turn.message);
  sendJson(res, 202, turnState(next));
}

async function decideAction(
  ctx: Ctx,
  req: IncomingMessage,
  res: ServerResponse,
  chatId: string,
  turnId: string,
  actionId: string,
): Promise<void> {
  const found = findTurn(ctx, chatId, turnId);
  if (!found) {
    sendError(ctx, res, 404, "not_found", "no such turn");
    return;
  }
  const body = await parseBody(ctx, req, res);
  if (body === undefined) return;
  if (!hasOnlyKeys(body, ["decision"]) || (body.decision !== "apply" && body.decision !== "deny")) {
    sendError(ctx, res, 400, "invalid_request", "decision must be apply or deny");
    return;
  }
  const { turn } = found;
  if (!turn.actionIds.includes(actionId)) {
    sendError(ctx, res, 404, "not_found", "no such action");
    return;
  }
  if (turn.state !== "awaiting_action" || turn.pendingAction?.id !== actionId) {
    sendError(ctx, res, 409, "action_not_pending", "this action is not the pending one");
    return;
  }
  resumeAfterDecision(ctx, turn, actionId, body.decision);
  sendJson(res, 202, turnState(turn));
}
