import type {
  ChatModelAdapter,
  ChatModelRunResult,
  CompleteAttachment,
  ThreadAssistantMessagePart,
  ThreadMessageLike,
} from "@assistant-ui/react";

import { COMPACT_PART_NAME, type ChatEvent } from "../lib/events.ts";
import { createLineSplitter } from "../lib/line-splitter.ts";
import type {
  TranscriptAttachment,
  TranscriptMessage,
  TranscriptPart,
} from "../lib/transcript.ts";

/**
 * The browser side of a chat run: POST the message, read the NDJSON reply, and
 * yield the growing assistant message to the thread. Kept apart from the React
 * component so the wire handling stays in one place.
 */

export interface ChatRequest {
  /** The text of the last user message, trimmed. */
  readonly message: string;
  /** The id of the last user message. Empty when it has none. */
  readonly messageId: string;
  /** The session this run resumes, or null for a new chat. */
  readonly sessionId: string | null;
}

export interface ChatAdapterConfig {
  /** The URL the message is POSTed to. Read once per run. */
  readonly endpoint: () => string;
  /** The JSON body to POST. Serialised with JSON.stringify. */
  readonly body: (request: ChatRequest) => unknown;
  /** Session-id storage: `load` before each run, `save` when the run reports or forgets a session. */
  readonly session: {
    readonly load: () => string | null;
    readonly save: (sessionId: string | null) => void;
  };
  /** The full model id, once the run reports it. */
  readonly onModel?: (model: string) => void;
  /**
   * The run's place in the line for a free slot: 1 is next. Null once the run has started, or
   * when it ends while it waits.
   */
  readonly onQueued?: (position: number | null) => void;
  /** Called when a run that started ends, however it ends. */
  readonly onRunEnded?: () => void;
  /** The fetch to use. Defaults to the global fetch. Tests and the playground pass a fake. */
  readonly fetch?: typeof fetch;
}

/** The hooks a reply reads through. The POST run and the follow stream both take them. */
export type ReplyHooks = Pick<ChatAdapterConfig, "session" | "onModel" | "onQueued">;

/**
 * Why a follow stream did not run: the turn ended before the GET (409 no_turn_in_progress),
 * or the route failed or could not be reached.
 */
export type FollowUnavailable = "ended" | "failed";

export interface FollowConfig extends ReplyHooks {
  /** The follow URL. Read once per run. */
  readonly endpoint: () => string;
  /** Called when a follow that started ends, however it ends. Same role as the POST run's. */
  readonly onRunEnded?: () => void;
  /** Called instead of a reply when the follow cannot run. The app decides what to show. */
  readonly onUnavailable: (reason: FollowUnavailable) => void;
  /** The fetch to use. Defaults to the global fetch. */
  readonly fetch?: typeof fetch;
  /**
   * Aborts the follow on its own, without a stop. The app passes its unmount signal, so a
   * follow ends when the view goes, and the turn keeps running on the server.
   */
  readonly signal?: AbortSignal;
}

type RunOptions = Parameters<ChatModelAdapter["run"]>[0];
type Part = ThreadAssistantMessagePart;
type ToolCallPart = Extract<Part, { type: "tool-call" }>;

/** The id, text and image files of the last user message. */
function lastUserMessage(options: RunOptions): { id: string; text: string; files: File[] } {
  for (let i = options.messages.length - 1; i >= 0; i--) {
    const message = options.messages[i];
    if (message?.role !== "user") continue;
    const text = message.content
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("")
      .trim();
    // An attachment without a file (a restored one) is not uploaded.
    const files = (message.attachments ?? []).flatMap((attachment) =>
      attachment.file === undefined ? [] : [attachment.file],
    );
    return { id: message.id ?? "", text, files };
  }
  return { id: "", text: "", files: [] };
}

/** The text yielded when images cannot be sent, because the request body is not an object. */
const IMAGE_BODY_MESSAGE = "The request body must be an object to send images.";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The multipart form of a send with images (design D9): each own key of the body in order, as
 * one field (strings as is, numbers and booleans as text, other values as JSON, null and
 * undefined skipped), then each file as an `attachments` part named by the file.
 */
function multipartForm(body: Record<string, unknown>, files: File[]): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(body)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string") form.append(key, value);
    else if (typeof value === "number" || typeof value === "boolean") form.append(key, String(value));
    else form.append(key, JSON.stringify(value));
  }
  for (const file of files) form.append("attachments", file, file.name);
  return form;
}

/**
 * A tool call with no result yet. `id` is the tool_use id that `tool_result` names. `input` and
 * `card` are set on `args` only when the call sent one, so a call without them keeps its args as
 * before.
 */
function toolPart(
  id: string,
  name: string,
  path?: string,
  input?: Record<string, unknown>,
  card?: Record<string, string>,
): ToolCallPart {
  const args: Record<string, unknown> = {};
  if (path !== undefined) args.path = path;
  if (input !== undefined) args.input = input;
  if (card !== undefined) args.card = card;
  return {
    type: "tool-call",
    toolCallId: id,
    toolName: name,
    // The input is a JSON object off the wire, so the cast only narrows its type to the library's.
    args: args as ToolCallPart["args"],
    argsText: JSON.stringify(args),
  };
}

function textPart(text: string): Part {
  return { type: "text", text };
}

/** One transcript part as a thread part. Transcript tools are always finished. */
function transcriptPart(part: TranscriptPart): Part {
  if (part.type === "text") return textPart(part.text);
  if (part.type === "compact") {
    // The time is the stored one, and absent when the server sent none.
    const time = typeof part.createdAt === "string" ? { time: part.createdAt } : {};
    return { type: "data", name: COMPACT_PART_NAME, data: { trigger: part.trigger, ...time } };
  }
  return {
    ...toolPart(part.id, part.name, part.path, part.input, part.card),
    result: "done",
    isError: part.isError,
  };
}

/**
 * The time metadata of a stored message. Absent when the message has no `createdAt` key, so
 * its thread message is the same as before the key existed. Null is kept, and shows no time.
 */
function transcriptTime(createdAt: string | null | undefined): Pick<ThreadMessageLike, "metadata"> {
  if (createdAt === undefined) return {};
  return { metadata: { custom: { time: createdAt } } };
}

/**
 * The stored images of a user message as complete image attachments. Empty or
 * absent gives no key, so the thread message is the same as without images.
 */
function transcriptAttachments(
  index: number,
  attachments: TranscriptAttachment[] | undefined,
): Pick<ThreadMessageLike, "attachments"> {
  if (attachments === undefined || attachments.length === 0) return {};
  return {
    attachments: attachments.map((attachment, position): CompleteAttachment => ({
      id: `transcript-${index}-${position}`,
      type: "image",
      name: attachment.name,
      ...(attachment.contentType === undefined ? {} : { contentType: attachment.contentType }),
      status: { type: "complete" },
      content: [{ type: "image", image: attachment.url }],
    })),
  };
}

/** The transcript messages as the thread's import format. */
export function transcriptToThreadMessages(messages: TranscriptMessage[]): ThreadMessageLike[] {
  return messages.map((message, index): ThreadMessageLike => {
    if (message.role === "user") {
      return {
        role: "user",
        content: [{ type: "text", text: message.text }],
        ...transcriptAttachments(index, message.attachments),
        ...transcriptTime(message.createdAt),
      };
    }
    return {
      role: "assistant",
      content: message.parts.map(transcriptPart),
      ...transcriptTime(message.createdAt),
    };
  });
}

/** Pulls the server's `{error}` text out of a non-OK response. */
async function errorText(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // Not JSON. Fall through to the status.
  }
  return `The chat could not start (HTTP ${response.status}).`;
}

/**
 * The server's reason for a failed action: a non-empty `error`, else a non-empty `detail`
 * (FastAPI's), else the status. Never throws.
 */
export async function readActionError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown; detail?: unknown } | null;
    if (typeof body?.error === "string" && body.error.trim() !== "") return body.error;
    if (typeof body?.detail === "string" && body.detail.trim() !== "") return body.detail;
  } catch {
    // Not JSON. Fall through to the status.
  }
  return `The action failed (HTTP ${response.status}).`;
}

export function createChatAdapter(config: ChatAdapterConfig): ChatModelAdapter {
  return {
    async *run(options) {
      const { id, text: message, files } = lastUserMessage(options);
      const parts: Part[] = [];
      try {
        const url = config.endpoint();
        const body = config.body({ message, messageId: id, sessionId: config.session.load() });
        let init: RequestInit;
        if (files.length === 0) {
          init = {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
            signal: options.abortSignal,
          };
        } else {
          // No content-type header: fetch sets the multipart boundary itself.
          if (!isPlainObject(body)) {
            yield { content: [textPart(IMAGE_BODY_MESSAGE)] };
            return;
          }
          init = {
            method: "POST",
            body: multipartForm(body, files),
            signal: options.abortSignal,
          };
        }
        const response = await (config.fetch ?? globalThis.fetch)(url, init);

        if (!response.ok || response.body === null) {
          yield { content: [textPart(await errorText(response))] };
          return;
        }
        yield* readReply(response.body, parts, config);
      } catch (error) {
        // Aborted or the connection broke. Close the open tool rows before the error goes on.
        if (settleTools(parts, true)) yield { content: [...parts] };
        throw error;
      } finally {
        config.onRunEnded?.();
      }
    },
  };
}

/**
 * The follow stream of a turn that is already running. It GETs the follow URL
 * and folds the replay and the live lines the way the POST run does. It never POSTs. A 409
 * or a failed connection yields no reply and reports through `onUnavailable`. An abort
 * rethrows, as the POST run does, so the runtime treats it as a stop.
 */
export function createFollowStream(
  config: FollowConfig,
): (options: RunOptions) => AsyncGenerator<ChatModelRunResult, void, unknown> {
  return async function* run(options) {
    const parts: Part[] = [];
    const { signal, release } = eitherSignal(options.abortSignal, config.signal);
    try {
      let response: Response;
      try {
        response = await (config.fetch ?? globalThis.fetch)(config.endpoint(), {
          method: "GET",
          signal,
        });
      } catch (error) {
        if (signal.aborted) throw error;
        config.onUnavailable("failed");
        return;
      }
      if (response.status === 409) {
        config.onUnavailable("ended");
        return;
      }
      if (!response.ok || response.body === null) {
        config.onUnavailable("failed");
        return;
      }
      yield* readReply(response.body, parts, config);
    } catch (error) {
      if (settleTools(parts, true)) yield { content: [...parts] };
      if (signal.aborted) throw error;
      // The connection broke mid-reply. The turn may still run, so the app re-reads the chat.
      config.onUnavailable("failed");
    } finally {
      release();
      config.onRunEnded?.();
    }
  };
}

/**
 * A signal that aborts when either input does, with `release` to drop the listeners. With no
 * second signal it is the first one, unchanged.
 */
function eitherSignal(
  first: AbortSignal,
  second: AbortSignal | undefined,
): { signal: AbortSignal; release: () => void } {
  if (second === undefined) return { signal: first, release: () => {} };
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (first.aborted || second.aborted) controller.abort();
  first.addEventListener("abort", abort, { once: true });
  second.addEventListener("abort", abort, { once: true });
  const release = () => {
    first.removeEventListener("abort", abort);
    second.removeEventListener("abort", abort);
  };
  return { signal: controller.signal, release };
}

/**
 * Reads one NDJSON reply body into `parts`, yielding the growing message after each event.
 * Shared by the POST run and the follow stream, so both fold events the same way. Queued
 * events go to `onQueued`: each position as it arrives, then null at the first other event,
 * or in `finally` when the reply ends while the run still waits.
 */
async function* readReply(
  body: ReadableStream<Uint8Array>,
  parts: Part[],
  hooks: ReplyHooks,
): AsyncGenerator<ChatModelRunResult> {
  const splitter = createLineSplitter();
  const reader = body.getReader();
  let failed = false;
  let queued = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      const lines = done ? splitter.end() : splitter.push(value);
      for (const line of lines) {
        const event = JSON.parse(line) as ChatEvent;
        if (event.type === "queued") {
          queued = true;
          hooks.onQueued?.(event.position);
          continue;
        }
        if (queued) {
          queued = false;
          hooks.onQueued?.(null);
        }
        if (event.type === "meta") hooks.onModel?.(event.model);
        if (event.type === "error" || (event.type === "done" && event.isError)) failed = true;
        applyEvent(event, parts, (sessionId) => hooks.session.save(sessionId));
        yield { content: [...parts] };
      }
      if (done) break;
    }
    // The reply is over, so no tool can still be running.
    if (settleTools(parts, failed)) yield { content: [...parts] };
    // The reply's time is the browser's receive time of its end. Only this yield
    // carries metadata, so the time stays on the message.
    yield { content: [...parts], metadata: { custom: { time: new Date().toISOString() } } };
  } finally {
    if (queued) hooks.onQueued?.(null);
  }
}

/**
 * Gives every tool call without a result its final state: failed when the run failed
 * or was stopped, else done. Returns whether any part changed.
 */
function settleTools(parts: Part[], failed: boolean): boolean {
  let changed = false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part?.type !== "tool-call" || part.result !== undefined) continue;
    parts[i] = { ...part, result: "done", isError: failed };
    changed = true;
  }
  return changed;
}

/** Folds one event into the assistant message parts. */
function applyEvent(
  event: ChatEvent,
  parts: Part[],
  saveSession: (sessionId: string | null) => void,
): void {
  switch (event.type) {
    // The thread draws no row for action events. The app shows a pending action from the turn state.
    case "meta":
    case "queued":
    case "action":
    case "action_result":
      return;
    case "text": {
      const last = parts.at(-1);
      if (last?.type === "text") {
        parts[parts.length - 1] = textPart(last.text + event.text);
      } else {
        parts.push(textPart(event.text));
      }
      return;
    }
    case "tool":
      parts.push(toolPart(event.id, event.name, event.path, event.input, event.card));
      return;
    case "tool_result": {
      const index = parts.findIndex(
        (part) => part.type === "tool-call" && part.toolCallId === event.id,
      );
      const part = parts[index];
      if (part?.type === "tool-call") {
        parts[index] = { ...part, result: "done", isError: event.isError };
      }
      return;
    }
    case "done":
      saveSession(event.sessionId);
      if (event.isError) parts.push(textPart(event.result || "The run ended with an error."));
      return;
    case "error":
      if (event.code === "session_not_found") saveSession(null);
      parts.push(textPart(event.message));
      return;
    case "compact":
      // The marker is a data part at its place among the parts. It never merges
      // with a text part, so a text after it starts a new one.
      parts.push({
        type: "data",
        name: COMPACT_PART_NAME,
        data: { trigger: event.trigger, time: new Date().toISOString() },
      });
      return;
  }
}
