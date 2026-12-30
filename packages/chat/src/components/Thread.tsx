"use client";

import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useId,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ChangeEvent,
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  AttachmentPrimitive,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  type GroupByContext,
  type PartState,
  type ThreadMessage,
  type ToolCallMessagePartComponent,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";
import { MarkdownTextPrimitive, type SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  FilePen,
  LoaderCircle,
  MessageSquare,
  Minimize2,
  Paperclip,
  Send as SendIcon,
  Square,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import { Popover } from "radix-ui";
import remarkGfm from "remark-gfm";

import { COMPACT_PART_NAME } from "../lib/events.ts";
import { Button } from "../ui/button.tsx";
import { Skeleton } from "../ui/skeleton.tsx";
import {
  IMAGE_ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS,
  imageRejection,
} from "../lib/attachments.ts";
import {
  defaultDraftKey,
  pruneDrafts,
  readDraft,
  writeDraft,
} from "../lib/draft-store.ts";
import {
  CONTEXT_KIND,
  formatFullMessageTime,
  formatMessageTime,
} from "../lib/message-meta.ts";
import {
  joinQueued,
  mergeIntoComposer,
  useMemoryMessageQueue,
  type ChatMessageQueue,
  type ChatQueuedMessage,
} from "../lib/message-queue.ts";
import {
  CODE_BLOCK_DEFAULT_LABELS,
  CodeBlockLabelsContext,
  CopyButton,
  COPY_BUTTON_CLASS_NAME,
  HighlightedCodeBlock,
  useCopied,
} from "./CodeBlock.tsx";
import { ToolItemsPanel, type ToolItemsPanelConfig } from "./ToolItemsPanel.tsx";
import { ToolGroup } from "./ToolGroup.tsx";
import {
  TOOL_ROW_DEFAULT_LABELS,
  ToolRow,
  ToolRowLabelsContext,
  type ToolRowLabels,
  type ToolRowStatus,
} from "./ToolRow.tsx";
import { toolDetail } from "../lib/tool-detail.ts";

/** The texts of the composer, its buttons and its helper line. The `labels` prop replaces any of them. */
export interface ThreadLabels {
  readonly send: string;
  readonly stop: string;
  readonly stopping: string;
  readonly keyboardHint: string;
  /** The send-key hint in the integrated composer, default `⌘↵`. An app on Windows sets `Ctrl↵`. */
  readonly sendKey: string;
  /** The Queue button, while a run holds the queue on. */
  readonly queue: string;
  /** The helper line while a run holds the queue on. */
  readonly queueHint: string;
  /** The placeholder of the default input while a run holds the queue on. */
  readonly queuePlaceholder: string;
  /** The queue note for one queued message. */
  readonly queuedOne: string;
  /** The queue note for more than one queued message. */
  readonly queuedMany: string;
  /** The tag on each queued message. */
  readonly queuedTag: string;
  /** The Edit button of a queued message. */
  readonly edit: string;
  /** The Remove button of a queued message. */
  readonly remove: string;
  /** The attach button of the composer, with the `attachments` prop on. */
  readonly attach: string;
  /** The Remove button of a pending image in the composer. */
  readonly removeAttachment: string;
  /** The reason a file is not a PNG, JPEG, GIF or WebP image. */
  readonly attachmentType: string;
  /** The reason an image is larger than 10 MB. */
  readonly attachmentSize: string;
  /** The reason a fifth image is not added. */
  readonly attachmentCount: string;
  /** The reason Send does not send images without text. */
  readonly attachmentNeedsText: string;
  /** The reason Queue does not queue images. */
  readonly attachmentQueue: string;
  /** The visible text of a code block's Copy button, with `copyAndHighlight` on, and of a tool row's Command or Args Copy button, with `expandableTools` on. */
  readonly copy: string;
  /** The accessible name of a code block's Copy button, with `copyAndHighlight` on. */
  readonly copyCode: string;
  /** The text and accessible name of a Copy button after a copy, with `copyAndHighlight` or `expandableTools` on. */
  readonly copied: string;
  /** The text and accessible name of a reply's Copy reply button, with `copyAndHighlight` on. */
  readonly copyReply: string;
  /** The title of a tool row's input section, for a command string, with `expandableTools` on. */
  readonly toolCommand: string;
  /** The title of a tool row's input section, for a JSON object, with `expandableTools` on. */
  readonly toolArgs: string;
  /** The title of a tool row's output section, with `expandableTools` on. */
  readonly toolOutput: string;
  /** The title of a tool row's output section when the call failed, with `expandableTools` on. */
  readonly toolErrorOutput: string;
  /** The text and accessible name of a tool row's output Copy button, with `expandableTools` on. */
  readonly copyOutput: string;
  /** The meta text of a tool row whose result has not arrived, with `expandableTools` on. */
  readonly toolRunning: string;
  /** The marker row after an automatic compaction, near the context limit. */
  readonly compactAuto: string;
  /** The marker row after a compaction the user asked for. */
  readonly compactManual: string;
  /** The marker row after the backend compacted an idle chat before its prompt cache expired. */
  readonly compactIdle: string;
}

const DEFAULT_THREAD_LABELS: ThreadLabels = {
  send: "Send",
  stop: "Stop",
  stopping: "Stopping…",
  keyboardHint: "Shift+Enter to send. Enter adds a new line.",
  sendKey: "⌘↵",
  queue: "Queue",
  queueHint: "Shift+Enter queues · Esc stops · ↑ edits the last queued",
  queuePlaceholder: "Type your next message. It waits until this reply ends.",
  queuedOne: "Sends when this reply ends.",
  queuedMany: "Sends as one message when this reply ends.",
  queuedTag: "Queued",
  edit: "Edit",
  remove: "Remove",
  attach: "Attach image",
  removeAttachment: "Remove image",
  attachmentType: "Only PNG, JPEG, GIF and WebP images can be attached.",
  attachmentSize: "Each image must be 10 MB or smaller.",
  attachmentCount: "At most 4 images per message.",
  attachmentNeedsText: "Add a message to send with the images.",
  attachmentQueue: "Images send with your next message, after this reply ends.",
  ...CODE_BLOCK_DEFAULT_LABELS,
  ...TOOL_ROW_DEFAULT_LABELS,
  compactAuto: "Compacted automatically near the context limit · the agent continues from a summary",
  compactManual: "Compacted by you · the agent continues from a summary",
  compactIdle: "Compacted while idle, before the cache expired · the agent continues from a summary",
};

/** Plugins and component overrides are module constants, so the markdown does not re-render for them. */
const REMARK_PLUGINS = [remarkGfm];

const MARKDOWN_CLASS_NAME = "prose prose-sm dark:prose-invert chat-markdown max-w-none";

/**
 * Inline code that is not in a `pre` wraps anywhere, so a long path or token stays inside the
 * thread. Fenced blocks keep their own scroll. It sits on the assistant message root, not on the
 * markdown, because `markdownClassName` replaces the markdown class.
 */
export const INLINE_CODE_WRAP_CLASS_NAME = "[&_:not(pre)>code]:[overflow-wrap:anywhere]";

/**
 * A message root's width rule. Its flex items may shrink below their content, and its text wraps
 * anywhere, so a long URL, token or user line stays inside the thread. `anywhere` lowers the
 * min-content width, which `break-word` does not.
 */
const MESSAGE_WRAP_CLASS_NAME = "min-w-0 [overflow-wrap:anywhere]";

/**
 * A fenced block's wrapper. Its one `minmax(0,1fr)` column adds nothing to the min-content width,
 * so a long line does not widen a shrink-to-fit card. The column keeps the max-content width, so a
 * short block keeps its width and a long line scrolls inside the block.
 */
const CODE_BLOCK_CLASS_NAME = "my-2 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] overflow-hidden rounded-md border bg-muted";

/** A fenced block, with the language as its header when it has one. */
function ChatCodeBlock({ language, components: { Pre, Code }, code }: SyntaxHighlighterProps) {
  return (
    <div className={CODE_BLOCK_CLASS_NAME}>
      {language === "" ? null : (
        <div className="border-b px-3 py-1 font-mono text-xs text-muted-foreground">{language}</div>
      )}
      {/* The line scrolls sideways inside the pre. The pre does not wrap it. */}
      <Pre className="overflow-x-auto">
        <Code>{code}</Code>
      </Pre>
    </div>
  );
}

const MARKDOWN_COMPONENTS = { SyntaxHighlighter: ChatCodeBlock };

/** The code block of `copyAndHighlight`: highlighted, with a header and a Copy button. */
const HIGHLIGHT_MARKDOWN_COMPONENTS = { SyntaxHighlighter: HighlightedCodeBlock };

type MarkdownProps = ComponentProps<typeof MarkdownTextPrimitive>;

/** The props a message slot component receives: the message it is rendered for. */
export interface MessageSlotProps {
  readonly message: ThreadMessage;
}

/** The message and markdown slots, passed from Thread to the module-level message components. */
interface ThreadSlots {
  readonly UserMessageHeader?: ComponentType<MessageSlotProps>;
  readonly UserMessageFooter?: ComponentType<MessageSlotProps>;
  readonly AssistantMessageHeader?: ComponentType<MessageSlotProps>;
  readonly AssistantMessageFooter?: ComponentType<MessageSlotProps>;
  readonly remarkPlugins?: MarkdownProps["remarkPlugins"];
  readonly markdownComponents?: MarkdownProps["components"];
  readonly markdownClassName?: string;
  /** Set from the `copyAndHighlight` prop. Off, the code block and the reply row are today's. */
  readonly copyAndHighlight?: boolean;
  /** Set from the `expandableTools` prop. Off, every tool line is today's line. */
  readonly expandableTools?: boolean;
  /** Set from the `groupTools` prop. Off, the parts pass draws as it always did. */
  readonly groupTools?: boolean;
}

const ThreadSlotsContext = createContext<ThreadSlots>({});

function useThreadSlots(): ThreadSlots {
  return useContext(ThreadSlotsContext);
}

/** Tool components keyed by tool name, from the `toolsByName` prop. Absent, every tool uses ToolLine. */
type ToolsByName = Record<string, ToolCallMessagePartComponent | undefined>;

const ToolsByNameContext = createContext<ToolsByName | undefined>(undefined);

/** The `toolsInCard` names, as a set, from the `toolsInCard` prop. Absent, no tool moves into the card. */
const ToolsInCardContext = createContext<ReadonlySet<string> | undefined>(undefined);

/**
 * The `GroupedParts` `groupBy`: adjacent tool calls that have no by-name component and no
 * registered tool UI group under `group-tools`. A by-name tool, a tool with a registered UI, text
 * or data part stays ungrouped and breaks the run. Built in a memo on `toolsByName`, so the
 * grouped tree's memo holds across renders.
 */
function useToolGroupBy(toolsByName: ToolsByName | undefined) {
  return useMemo(
    (): ((part: PartState, context: GroupByContext) => readonly ["group-tools"] | readonly []) =>
      (part, context) =>
        part.type === "tool-call" &&
        (toolsByName === undefined || toolsByName[part.toolName] === undefined) &&
        context.toolUIs?.[part.toolName]?.[0] === undefined
          ? ["group-tools"]
          : [],
    [toolsByName],
  );
}

/** The speaker names of the labelled layout, from the `speakers` prop. Absent, the default layout. */
export interface ThreadSpeakers {
  readonly user: string;
  readonly assistant: string;
}

const SpeakersContext = createContext<ThreadSpeakers | undefined>(undefined);

/** Tone for a user message rendered as an event row via `userEventRow`. */
export type ChatEventTone = "warning" | "success" | "destructive" | "muted" | "primary";

/** Set from the `userEventRow` prop. Absent, every user message draws as a bubble. */
const UserEventRowContext = createContext<
  ((message: ThreadMessage) => ChatEventTone | null) | undefined
>(undefined);

/** Set from the `showMessageTime` prop. Off, no message renders a time. */
const ShowTimeContext = createContext(false);

/** Set from the `modelChangeLine` prop. Off, no user message draws a model or effort line. */
const ModelChangeLineContext = createContext(false);

type ComposerEnterHandler = (event: ReactKeyboardEvent<HTMLElement>) => void;

/** The composer's helper id, and the Enter handler an app input registers. See `useThreadComposerInput`. */
interface ComposerInputState {
  readonly hintId: string;
  readonly enterHandlerRef: { current: ComposerEnterHandler | null };
  /** The composer's send key, as a function. Set by Thread. See `submit` on `useThreadComposerInput`. */
  readonly submitRef: { current: (() => void) | null };
}

const ComposerInputContext = createContext<ComposerInputState | undefined>(undefined);

export interface ThreadComposerInputOptions {
  /**
   * Runs on each Enter in the composer, with or without Shift, before the package acts. Call
   * `event.preventDefault()` to stop the send and the new line. Enter from the Send button and
   * the model picker also reaches it, so check `event.target`.
   */
  readonly onEnter?: ComposerEnterHandler;
}

export interface ThreadComposerInput {
  /** The id of the helper line. Set it as the input's `aria-describedby`. */
  readonly hintId: string;
  /**
   * Sends the composer text as the Shift+Enter key does. Idle, it sends. While a run holds the
   * queue on, it queues. While a run holds it off, it does nothing.
   */
  readonly submit: () => void;
}

/**
 * For an app input rendered inside `Thread`, for example through the `input` prop. It returns the
 * helper line's id, a `submit` for the send key, and registers `onEnter`. One input per thread: a
 * second caller replaces the first. Throws outside a `Thread` composer.
 */
export function useThreadComposerInput(
  options: ThreadComposerInputOptions = {},
): ThreadComposerInput {
  const state = useContext(ComposerInputContext);
  if (state === undefined) {
    throw new Error(
      "useThreadComposerInput must be called inside a Thread composer. Render the input inside Thread, for example through the input prop.",
    );
  }
  const { onEnter } = options;
  const { enterHandlerRef, submitRef } = state;
  useLayoutEffect(() => {
    if (onEnter === undefined) return;
    enterHandlerRef.current = onEnter;
    return () => {
      if (enterHandlerRef.current === onEnter) enterHandlerRef.current = null;
    };
  }, [onEnter, enterHandlerRef]);
  const submit = useCallback(() => submitRef.current?.(), [submitRef]);
  return { hintId: state.hintId, submit };
}

/** One text part, rendered as markdown while it streams. Raw HTML in the reply stays text. */
function AssistantText() {
  const { remarkPlugins, markdownComponents, markdownClassName, copyAndHighlight } = useThreadSlots();
  const base = copyAndHighlight === true ? HIGHLIGHT_MARKDOWN_COMPONENTS : MARKDOWN_COMPONENTS;
  const components = useMemo(
    () => (markdownComponents === undefined ? base : { ...base, ...markdownComponents }),
    [base, markdownComponents],
  );
  return (
    <MarkdownTextPrimitive
      className={markdownClassName ?? MARKDOWN_CLASS_NAME}
      remarkPlugins={remarkPlugins ?? REMARK_PLUGINS}
      components={components}
      smooth
    />
  );
}

/** Draws nothing for a tool part, for a tool drawn elsewhere. */
function NoTool() {
  return null;
}

/** Draws nothing for a text part, for text drawn elsewhere. */
function NoText() {
  return null;
}

/**
 * The below-card tool dispatch: draws a `toolsByName` tool that did not draw inside the card and
 * has no registered tool UI. A `toolsInCard` tool and a registered tool UI both drew inside the
 * card, so this pass draws nothing for them.
 */
function BelowCardTool(props: ToolCallMessagePartProps) {
  const toolsByName = useContext(ToolsByNameContext);
  const toolsInCard = useContext(ToolsInCardContext);
  const registered = useAuiState((state) => state.tools.toolUIs[props.toolName]?.[0] !== undefined);
  const Tool =
    toolsByName !== undefined && Object.hasOwn(toolsByName, props.toolName)
      ? toolsByName[props.toolName]
      : undefined;
  if (Tool === undefined || toolsInCard?.has(props.toolName) === true || registered) return null;
  return <Tool {...props} />;
}

/**
 * One compact muted row per tool call: the tool name, the path it touched, and its status. With
 * `expandableTools` on, a call with input or output is an expandable row instead.
 */
export function ToolLine({ toolName, args, result, isError }: ToolCallMessagePartProps) {
  const { expandableTools } = useThreadSlots();
  const path = typeof args.path === "string" ? args.path : undefined;
  const Icon = toolName === "Edit" || toolName === "Write" ? FilePen : Wrench;
  const status: ToolRowStatus = result === undefined ? "running" : isError === true ? "failed" : "done";
  const detail = expandableTools === true ? toolDetail(args, result) : null;
  if (detail !== null) return <ToolRow toolName={toolName} detail={detail} status={status} />;
  // The path is one nowrap span in a `minmax(0,1fr)` column. It adds nothing to the min-content
  // width, so a long path truncates instead of widening the card, and a short one keeps its width.
  return (
    <p
      className="chat-tool my-1 grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 font-mono text-xs text-muted-foreground"
      data-status={status}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">
        {toolName}
        {path === undefined ? "" : ` · ${path}`}
      </span>
      <ToolStatusIcon status={status} />
    </p>
  );
}

function ToolStatusIcon({ status }: { readonly status: "running" | "done" | "failed" }) {
  if (status === "running") {
    return <LoaderCircle className="size-3.5 shrink-0 motion-safe:animate-spin" aria-hidden />;
  }
  if (status === "done") return <Check className="size-3.5 shrink-0" aria-hidden />;
  return <X className="size-3.5 shrink-0 text-destructive" aria-hidden />;
}

/**
 * Binds the composer text to the draft store for one chat key. It restores the
 * draft when the key changes, and writes each later change of the text. The restore is not
 * written back: its own text change is skipped once.
 */
function ComposerDraft({ draftKey }: { readonly draftKey: string }) {
  const aui = useAui();
  const text = useAuiState((state) => state.composer.text);
  const mounted = useRef(false);
  const seen = useRef(text);
  const restored = useRef<string | null>(null);

  useLayoutEffect(() => {
    const saved = readDraft(draftKey);
    const current = aui.composer.getState().text;
    // On mount an app's own text wins over the draft. A key change always shows the new chat's draft.
    if (mounted.current || current === "") {
      if (saved !== current) {
        restored.current = saved;
        aui.composer.setText(saved);
      }
    }
    mounted.current = true;
  }, [aui, draftKey]);

  useEffect(() => {
    if (seen.current === text) return;
    seen.current = text;
    if (restored.current === text) {
      restored.current = null;
      return;
    }
    writeDraft(draftKey, text);
  }, [text, draftKey]);

  return null;
}

/** What Thread calls on its queue flush: a Stop or Esc that ends the run on purpose. */
interface QueueFlushHandle {
  readonly markStopped: () => void;
}

/**
 * Sends the queued texts as one user message when a reply ends on its own. It records
 * the running assistant message, and sends only while that message is still the last one,
 * and no new run has started (R1). The check runs in a macrotask, because a send in the tick the
 * run ends starts the next run a few microtasks later. A run that Stop or Esc ended is skipped,
 * through the `markStopped` handle.
 */
function QueueFlush({
  queue,
  onError,
  ref,
}: {
  readonly queue: ChatMessageQueue;
  readonly onError: (reason: string) => void;
  readonly ref?: Ref<QueueFlushHandle>;
}) {
  const aui = useAui();
  const stoppedByComposer = useRef(false);
  useImperativeHandle(ref, () => ({ markStopped: () => void (stoppedByComposer.current = true) }), []);
  const running = useAuiState((state) => state.thread.isRunning);
  const last = useAuiState((state) => {
    const messages = state.thread.messages;
    return messages.length === 0 ? undefined : messages[messages.length - 1];
  });
  const queueRef = useRef(queue);
  const runMessageId = useRef<string | null>(null);
  const wasRunning = useRef(running);
  const flushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useLayoutEffect(() => {
    queueRef.current = queue;
  });

  useEffect(() => {
    if (wasRunning.current === running) return;
    wasRunning.current = running;
    if (running) {
      clearTimeout(flushTimer.current);
      runMessageId.current = null;
      stoppedByComposer.current = false;
      return;
    }
    if (stoppedByComposer.current) {
      stoppedByComposer.current = false;
      return;
    }
    if (queueRef.current.items.length === 0) return;
    flushTimer.current = setTimeout(() => {
      flushTimer.current = undefined;
      const current = queueRef.current;
      if (current.items.length === 0 || !isAtRunEnd(aui, runMessageId.current)) return;
      const text = joinQueued(current.items.map((item) => item.text));
      void (async () => {
        try {
          await current.onFlush();
        } catch (cause) {
          onError(failureReason(cause));
          return;
        }
        // A slow app flush can overlap a new run. The texts then go back to the composer, unsent.
        if (!isAtRunEnd(aui, runMessageId.current)) {
          aui.composer.setText(mergeIntoComposer([text], aui.composer.getState().text));
          onError("A reply started before the queue was sent. The queued text is back in the composer.");
          return;
        }
        aui.thread.append({ role: "user", content: [{ type: "text", text }] });
      })();
    }, 0);
  }, [running, aui, onError]);

  useEffect(() => () => clearTimeout(flushTimer.current), []);

  useEffect(() => {
    if (running && last?.role === "assistant") runMessageId.current = last.id;
  }, [running, last]);

  return null;
}

/**
 * Whether the run has ended and its assistant message is still the last one.
 * It reads fresh state, so a send that started a new run after the flip is seen.
 */
function isAtRunEnd(aui: ReturnType<typeof useAui>, runMessageId: string | null): boolean {
  const state = aui.thread.getState();
  const messages = state.messages;
  const lastId = messages.length === 0 ? undefined : messages[messages.length - 1]?.id;
  return !state.isRunning && lastId !== undefined && lastId === runMessageId;
}

/** The window after a run flips in which Send and Stop clicks are ignored. */
const GUARD_MS = 500;

/** Whether a value is a Promise, or another thenable that an action returns. */
function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as { then?: unknown } | null)?.then === "function";
}

/** The reason a failed action shows: an Error's message, else a non-empty string, else a fallback. */
function failureReason(cause: unknown): string {
  if (cause instanceof Error && cause.message.trim() !== "") return cause.message;
  if (typeof cause === "string" && cause.trim() !== "") return cause;
  return "The action failed.";
}

export interface PendingAction {
  /** True while the action's Promise is unsettled. */
  readonly pending: boolean;
  /** The reason the last run failed, or null. */
  readonly error: string | null;
  /** Runs the action. A call while one runs does nothing. It never rejects. */
  readonly run: () => Promise<void>;
  /** Clears the error. */
  readonly clear: () => void;
}

/**
 * The pending state of one action. `pending` is set in the click's render, a second
 * call in the same tick is dropped, and a void return settles at once with no pending state.
 */
export function usePendingAction(action: () => Promise<unknown> | void): PendingAction {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const actionRef = useRef(action);

  useLayoutEffect(() => {
    actionRef.current = action;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    if (mounted.current) setError(null);
    try {
      const result = actionRef.current();
      if (isPromiseLike(result)) {
        if (mounted.current) setPending(true);
        await result;
      }
    } catch (cause) {
      if (mounted.current) setError(failureReason(cause));
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }, []);

  const clear = useCallback(() => setError(null), []);
  return { pending, error, run, clear };
}

/** The spinner of a pending button. Motion-safe, like the tool status spinner. */
function PendingSpinner() {
  return <LoaderCircle className="size-3.5 shrink-0 motion-safe:animate-spin" aria-hidden />;
}

/** The props of `PendingButton`: the Button without `onClick`, which the pending action replaces. */
export interface PendingButtonProps extends Omit<ComponentProps<typeof Button>, "onClick"> {
  /** The action. It must settle, for example through the app's fetch timeout. */
  readonly onAction: () => Promise<unknown>;
  /** The label while the action runs. Defaults to the children. */
  readonly pendingLabel?: ReactNode;
}

/**
 * A button for an app action, such as Retry, a file or a hand-back. While the action
 * runs it is disabled and shows a spinner. A failure shows its reason after the button.
 */
export function PendingButton({
  onAction,
  pendingLabel,
  type = "button",
  disabled,
  children,
  ...props
}: PendingButtonProps) {
  const { pending, error, run } = usePendingAction(onAction);
  return (
    <>
      <Button
        {...props}
        type={type}
        disabled={disabled === true || pending}
        aria-busy={pending ? "true" : undefined}
        data-pending={pending ? "" : undefined}
        onClick={() => {
          void run();
        }}
      >
        {pending ? <PendingSpinner /> : null}
        {pending ? (pendingLabel ?? children) : children}
      </Button>
      {error === null ? null : (
        <p role="alert" className="chat-action-error text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  );
}

/** Provides the tool row labels to the thread's tool rows, only when `expandableTools` is on. */
function ToolRowLabelsScope({
  on,
  labels,
  children,
}: {
  readonly on: boolean;
  readonly labels: ToolRowLabels;
  readonly children: ReactNode;
}) {
  return on ? <ToolRowLabelsContext.Provider value={labels}>{children}</ToolRowLabelsContext.Provider> : children;
}

/** Provides the code block labels to the thread's markdown, only when `copyAndHighlight` is on. */
function CodeLabelsScope({
  on,
  labels,
  children,
}: {
  readonly on: boolean;
  readonly labels: ThreadLabels;
  readonly children: ReactNode;
}) {
  return on ? <CodeBlockLabelsContext.Provider value={labels}>{children}</CodeBlockLabelsContext.Provider> : children;
}

/** The defaults, with each defined override replacing its default. */
function withLabels<T extends object>(defaults: T, overrides: Partial<T> | undefined): T {
  const merged: T = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    const value = overrides?.[key];
    if (value !== undefined) merged[key] = value as T[keyof T];
  }
  return merged;
}

/** The state an action card shows. The app sets it from its server's answer. */
export type ActionCardState = "pending" | "applied" | "denied" | "refused";

/** The texts of an action card. */
export interface ActionCardLabels {
  readonly apply: string;
  readonly deny: string;
  readonly undo: string;
  readonly applying: string;
  readonly denying: string;
  readonly undoing: string;
  readonly pending: string;
  readonly applied: string;
  readonly denied: string;
  readonly refused: string;
  readonly send: string;
  readonly sending: string;
  readonly pick: string;
  readonly answer: string;
  readonly recommended: string;
  readonly rows: string;
  readonly options: string;
  /** The compact question line after an answer, as in "Q1 answered". */
  readonly answered: string;
  /** The compact approval line's lead word, as in "Needs your OK". */
  readonly needsOk: string;
  /** The compact approval's apply button. The non-compact card keeps `apply`. */
  readonly approve: string;
  /** The compact approval's apply button while the action runs. */
  readonly approving: string;
}

const DEFAULT_ACTION_CARD_LABELS: ActionCardLabels = {
  apply: "Apply",
  deny: "Deny",
  undo: "Undo",
  applying: "Applying…",
  denying: "Denying…",
  undoing: "Undoing…",
  pending: "Waiting for your decision",
  applied: "Applied",
  denied: "Denied",
  refused: "Refused",
  send: "Send",
  sending: "Sending…",
  pick: "Pick",
  answer: "Your answer",
  recommended: "recommended",
  rows: "Change set",
  options: "Options",
  answered: "answered",
  needsOk: "Needs your OK",
  approve: "Approve",
  approving: "Approving…",
};

/** One row of a rows list: a mono label, then the text. */
export interface ActionCardRow {
  readonly label: string;
  readonly text: ReactNode;
}

/** One option. `id` is the mono label, the button text and the `onPick` value. */
export interface ActionCardOption {
  readonly id: string;
  readonly text: ReactNode;
  readonly recommended?: boolean;
}

interface ActionCardCommonProps {
  /** The card's title. */
  readonly title: ReactNode;
  /** The state the card shows. It never changes on its own. */
  readonly state: ActionCardState;
  /** The body of the card, such as a summary, a diff or paths. */
  readonly children?: ReactNode;
  /** The texts of the card. */
  readonly labels?: Partial<ActionCardLabels>;
  /** True while the app runs or waits on an action. Disables every button and the answer field. */
  readonly busy?: boolean;
  /**
   * Opt-in. With `state` `applied` or `denied`, the card draws one line: the state word, a dot,
   * the title (truncated), `result` at the end, and Undo on the applied line when `onUndo` is set.
   * Undone is `denied` with `labels.denied: "Undone"`. Pending and refused cards draw as before.
   * Off by default, so cards that do not set it keep their layout.
   */
  readonly resolvedRow?: boolean;
  /**
   * Opt-in compact layout. With `options` it draws a question: one small row of the question code
   * (`question`) and one chip per option, or one answered line in a final state. Without `onPick` a
   * chip appends `"<question> <id>"` as an ordinary user message through the thread. With
   * `onApply`/`onDeny` it draws one approval line: the "Needs your OK" word, the title, Deny and
   * Approve, and `children` below as the exact call. `refused` draws the same line with the reason.
   * Off by default. With `onSend` the card renders today's layout, and `label`, `meta` and `rows`
   * are not drawn.
   */
  readonly compact?: boolean;
  /**
   * The question code, such as `"Q1"`. It leads the compact question row and the answered line, and
   * prefixes the chip's message. Without it the row has no lead label.
   */
  readonly question?: string;
}

type ActionCardHeaderProps =
  | { readonly label?: undefined; readonly meta?: undefined }
  | { readonly label: string; readonly meta?: ReactNode };

type ActionCardOutcomeProps =
  | { readonly reason?: string | null; readonly result?: undefined }
  | { readonly result: ReactNode; readonly reason?: undefined };

type ActionCardBodyProps =
  | {
      /** Runs on Apply. The buttons stay disabled until the Promise settles. It must settle. */
      readonly onApply?: () => Promise<unknown>;
      /** Runs on Deny. The buttons stay disabled until the Promise settles. It must settle. */
      readonly onDeny?: () => Promise<unknown>;
      /** Runs on Undo. The buttons stay disabled until the Promise settles. It must settle. */
      readonly onUndo?: () => Promise<unknown>;
      /** A labelled list body, drawn before `children`. */
      readonly rows?: readonly ActionCardRow[];
      readonly options?: undefined;
      readonly onPick?: undefined;
      readonly onSend?: undefined;
    }
  | {
      /** The options, one button each. The recommended one is the primary button and comes last. */
      readonly options: readonly ActionCardOption[];
      /**
       * Runs on an option's button with its id. The buttons stay disabled until it settles. With
       * `compact` and no `onPick`, a chip appends its option as an ordinary user message instead.
       */
      readonly onPick?: (id: string) => Promise<unknown>;
      readonly rows?: undefined;
      readonly onApply?: undefined;
      readonly onDeny?: undefined;
      readonly onUndo?: undefined;
      readonly onSend?: undefined;
    }
  | {
      /** Runs on Send with the trimmed answer. The buttons stay disabled until it settles. */
      readonly onSend: (answer: string) => Promise<unknown>;
      readonly rows?: undefined;
      readonly options?: undefined;
      readonly onPick?: undefined;
      readonly onApply?: undefined;
      readonly onDeny?: undefined;
      readonly onUndo?: undefined;
    };

/** The props of `ActionCard`. The card is controlled: the app sets `state`. */
export type ActionCardProps = ActionCardCommonProps &
  ActionCardHeaderProps &
  ActionCardOutcomeProps &
  ActionCardBodyProps;

/** One action button of a card. Its pending label and spinner show while its action runs. */
function ActionButton({
  label,
  pendingLabel,
  ariaLabel,
  running,
  locked,
  variant,
  className,
  onClick,
}: {
  readonly label: string;
  readonly pendingLabel: string;
  readonly ariaLabel?: string;
  readonly running: boolean;
  readonly locked: boolean;
  readonly variant: "default" | "outline";
  readonly className?: string;
  readonly onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      className={className}
      disabled={locked}
      aria-label={ariaLabel}
      aria-busy={running ? "true" : undefined}
      data-pending={running ? "" : undefined}
      onClick={onClick}
    >
      {running ? <PendingSpinner /> : null}
      {running ? pendingLabel : label}
    </Button>
  );
}

/** The root classes of a labelled card, by state: the board layout and its border tone (design D7). */
const LABELLED_CARD_CLASS: Record<ActionCardState, string> = {
  pending:
    "chat-action-card my-2 flex w-full max-w-[620px] flex-col gap-2 rounded-[10px] border border-[color:color-mix(in_srgb,var(--warning,var(--primary))_40%,transparent)] bg-card p-3 text-sm shadow-sm",
  applied:
    "chat-action-card my-2 flex w-full max-w-[620px] flex-col gap-2 rounded-[10px] border border-[color:color-mix(in_srgb,var(--success,var(--primary))_40%,transparent)] bg-card p-3 text-sm shadow-sm",
  denied:
    "chat-action-card my-2 flex w-full max-w-[620px] flex-col gap-2 rounded-[10px] border border-[color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)] bg-card p-3 text-sm shadow-sm",
  refused:
    "chat-action-card my-2 flex w-full max-w-[620px] flex-col gap-2 rounded-[10px] border border-[color:color-mix(in_srgb,var(--destructive)_40%,transparent)] bg-card p-3 text-sm shadow-sm",
};

/** The header label of a labelled card. Its colour is the warning token, the same in every state. */
const HEADER_LABEL_CLASS =
  "text-[11px] font-semibold uppercase tracking-[0.05em] text-[color:color-mix(in_srgb,var(--warning,var(--primary))_60%,var(--foreground))]";

/** The end line of a labelled card's final state, by state (design D2, D7). */
const END_LINE_CLASS: Record<Exclude<ActionCardState, "pending">, string> = {
  applied:
    "text-[13px] text-[color:color-mix(in_srgb,var(--success,var(--primary))_60%,var(--foreground))]",
  denied: "text-[13px] text-muted-foreground",
  refused:
    "text-[13px] text-[color:color-mix(in_srgb,var(--destructive)_60%,var(--foreground))]",
};

/** The rows list and the options list. */
const LIST_CLASS =
  "bg-muted rounded-lg px-2.5 py-2 flex flex-col gap-1 text-[13px] leading-[18px] list-none";

/** The mono label of a row or an option. */
const LIST_LABEL_CLASS =
  "font-mono text-xs text-[color:color-mix(in_srgb,var(--primary)_60%,var(--foreground))]";

/** The recommended mark after an option. */
const RECOMMENDED_CLASS =
  "text-[11px] font-semibold text-[color:color-mix(in_srgb,var(--success,var(--primary))_60%,var(--foreground))]";

/** The answer field. */
const FIELD_CLASS =
  "w-full bg-muted border border-input rounded-lg px-2.5 py-2 text-[13px] leading-[18px]";

/** The one chip row of a compact question (iq1). */
const COMPACT_ROW_CLASS =
  "chat-action-card my-2 flex w-full max-w-[620px] flex-wrap items-center gap-1.5";

/** A compact chip and the one answered line's text. */
const COMPACT_CHIP_CLASS = "h-[22px] rounded-full px-2.5 font-mono text-xs";

/** The success-toned border of the recommended chip. */
const COMPACT_CHIP_RECOMMENDED_CLASS =
  "border-[color:color-mix(in_srgb,var(--success,var(--primary))_60%,transparent)]";

/** The question code that leads the chip row and the closed question line. */
const COMPACT_CODE_CLASS = "shrink-0 font-mono text-[11px] text-muted-foreground";

/** A compact status dot: 6px, tone from the state. */
const COMPACT_DOT_CLASS = "size-1.5 shrink-0 rounded-full";

/** The compact approval root: warning border at 40%, 8px radius and the board's padding (ca1). */
const COMPACT_APPROVAL_CLASS =
  "chat-action-card my-2 flex w-full max-w-[620px] flex-col gap-1.5 rounded-lg border border-[color:color-mix(in_srgb,var(--warning,var(--primary))_40%,transparent)] bg-card px-2 py-1.5 pl-2.5 text-sm";

/**
 * Provides the thread append for a compact chip row. Mounted only when `onPick` is unset, so
 * `useAui` runs only inside a `Thread` (design D3). Its `children` receive whether the thread runs.
 */
function CompactChipSender({
  question,
  register,
  children,
}: {
  readonly question?: string;
  readonly register: (append: ((id: string) => void) | null) => void;
  readonly children: (running: boolean) => ReactNode;
}) {
  const aui = useAui();
  const running = useAuiState((state) => state.thread.isRunning);
  useEffect(() => {
    register((id) => {
      const text = question === undefined || question === "" ? id : `${question} ${id}`;
      aui.thread.append({ role: "user", content: [{ type: "text", text }] });
    });
    return () => register(null);
  }, [aui, question, register]);
  return <>{children(running)}</>;
}

/**
 * One card for an app action, such as a proposed change, a gate or an approval. The app renders it
 * from a tool view in `toolsByName`, and sets `state` from its server's answer. The buttons follow
 * the state: pending has the decision buttons, applied has Undo, and denied and refused have none.
 * While one action runs, every button is disabled. After it settles they stay disabled until
 * `state` changes. A failed action shows its reason in the card and leaves the state as it is.
 * With `label` set, the card draws the board layout: a header, a toned border, right-aligned
 * buttons and the result at the end. With `resolvedRow` set and state applied or denied, the card
 * draws one line instead: the state word, the title, the result and Undo (design D4 to D6).
 * With `compact` set, the card draws the inline form instead: a question chip row or answered line
 * with `options`, a compact approval line with `onApply`/`onDeny`, or the same one line with the
 * reason when refused (design D1 to D6).
 */
export function ActionCard(props: ActionCardProps) {
  const {
    title,
    state,
    children,
    reason,
    onApply,
    onDeny,
    onUndo,
    labels,
    label,
    meta,
    rows,
    options,
    onPick,
    onSend,
    busy,
    result,
    resolvedRow,
    compact,
    question,
  } = props;
  const text = withLabels(DEFAULT_ACTION_CARD_LABELS, labels);
  const titleId = useId();
  const wordId = useId();
  const labelled = label !== undefined;
  // The compact question form: `options` with `compact` (design D1, D3).
  const compactQuestion = compact === true && options !== undefined;
  // The compact approval form: `onApply`/`onDeny` with `compact`, never with `onSend` (D1, D5).
  const compactApproval =
    compact === true &&
    options === undefined &&
    onSend === undefined &&
    (onApply !== undefined || onDeny !== undefined);
  // The one-line row of boards ar1 to ar3: applied and denied only (design D4). A compact
  // approval in a final state reuses it, as if `resolvedRow` were set (D5).
  const rowLayout =
    (resolvedRow === true || (compact === true && compactApproval)) &&
    (state === "applied" || state === "denied");
  // The state in which the last action settled. Its buttons stay disabled until `state` differs.
  const [settledIn, setSettledIn] = useState<ActionCardState | null>(null);
  // The option being picked. The pick action reads its id from the ref, set before it runs.
  const [pickingId, setPickingId] = useState<string | null>(null);
  const pickIdRef = useRef<string | null>(null);
  // The thread append a compact chip without `onPick` registers (design D3).
  const appendRef = useRef<((id: string) => void) | null>(null);
  const registerAppend = useCallback((append: ((id: string) => void) | null) => {
    appendRef.current = append;
  }, []);
  const [draft, setDraft] = useState("");
  const apply = usePendingAction(async () => {
    await onApply?.();
    setSettledIn(state);
  });
  const deny = usePendingAction(async () => {
    await onDeny?.();
    setSettledIn(state);
  });
  const undo = usePendingAction(async () => {
    await onUndo?.();
    setSettledIn(state);
  });
  const pick = usePendingAction(async () => {
    const id = pickIdRef.current;
    if (id === null) return;
    if (onPick !== undefined) await onPick(id);
    else appendRef.current?.(id);
    setSettledIn(state);
  });
  const send = usePendingAction(async () => {
    await onSend?.(draft.trim());
    setSettledIn(state);
  });
  const { clear: clearApply } = apply;
  const { clear: clearDeny } = deny;
  const { clear: clearUndo } = undo;
  const { clear: clearPick } = pick;
  const { clear: clearSend } = send;
  const clearErrors = useCallback(() => {
    clearApply();
    clearDeny();
    clearUndo();
    clearPick();
    clearSend();
  }, [clearApply, clearDeny, clearUndo, clearPick, clearSend]);
  // A compact chip selects its option: the pick action reads the id from the ref (design D3).
  const selectOption = useCallback(
    (id: string) => {
      clearErrors();
      pickIdRef.current = id;
      setPickingId(id);
      void pick.run();
    },
    [clearErrors, pick],
  );
  // A new state from the app means the earlier action's reason no longer applies.
  useEffect(() => {
    clearErrors();
  }, [state, clearErrors]);
  const locked =
    busy === true ||
    apply.pending ||
    deny.pending ||
    undo.pending ||
    pick.pending ||
    send.pending ||
    settledIn === state;
  const error = apply.error ?? deny.error ?? undo.error ?? pick.error ?? send.error;
  const finalText =
    state === "pending"
      ? text.pending
      : state === "applied"
        ? text.applied
        : state === "denied"
          ? text.denied
          : reason !== undefined && reason !== null && reason.trim() !== ""
            ? `${text.refused}: ${reason}`
            : text.refused;
  // The app's result replaces the state text in a final state. A pending card shows its state text.
  const lineText = state === "pending" ? finalText : (result ?? finalText);

  const applyButton =
    state === "pending" && onApply !== undefined ? (
      <ActionButton
        key="apply"
        label={text.apply}
        pendingLabel={text.applying}
        running={apply.pending}
        locked={locked}
        variant="default"
        onClick={() => {
          clearErrors();
          void apply.run();
        }}
      />
    ) : null;
  const denyButton =
    state === "pending" && onDeny !== undefined ? (
      <ActionButton
        key="deny"
        label={text.deny}
        pendingLabel={text.denying}
        running={deny.pending}
        locked={locked}
        variant="outline"
        onClick={() => {
          clearErrors();
          void deny.run();
        }}
      />
    ) : null;
  const undoButton =
    state === "applied" && onUndo !== undefined ? (
      <ActionButton
        key="undo"
        label={text.undo}
        pendingLabel={text.undoing}
        running={undo.pending}
        locked={locked}
        variant="outline"
        className={rowLayout ? "h-6 px-2.5 text-xs" : undefined}
        onClick={() => {
          clearErrors();
          void undo.run();
        }}
      />
    ) : null;
  const recommendedIndex = options?.findIndex((option) => option.recommended === true) ?? -1;
  // Options in order, with the recommended one last.
  const optionButtons: ReactNode[] =
    state === "pending" && options !== undefined && onPick !== undefined
      ? options
          .map((option, index) => ({ option, recommended: index === recommendedIndex }))
          .sort((a, b) => Number(a.recommended) - Number(b.recommended))
          .map(({ option, recommended }) => (
            <ActionButton
              key={option.id}
              label={option.id}
              pendingLabel={option.id}
              ariaLabel={`${text.pick} ${option.id}`}
              running={pick.pending && pickingId === option.id}
              locked={locked}
              variant={recommended ? "default" : "outline"}
              onClick={() => {
                clearErrors();
                pickIdRef.current = option.id;
                setPickingId(option.id);
                void pick.run();
              }}
            />
          ))
      : [];
  const sendButton =
    state === "pending" && onSend !== undefined ? (
      <ActionButton
        key="send"
        label={text.send}
        pendingLabel={text.sending}
        running={send.pending}
        locked={locked || draft.trim() === ""}
        variant="default"
        onClick={() => {
          clearErrors();
          void send.run();
        }}
      />
    ) : null;

  // Labelled cards draw Deny before Apply. Unlabelled cards keep today's Apply, then Deny.
  const pendingButtons: ReactNode[] = [];
  if (state === "pending") {
    pendingButtons.push(
      ...(labelled ? [denyButton, applyButton] : [applyButton, denyButton]),
      ...optionButtons,
      sendButton,
    );
  }
  const undoButtons: ReactNode[] = undoButton === null ? [] : [undoButton];
  const buttonRow = labelled ? pendingButtons : [...pendingButtons, ...undoButtons];
  const buttonRowNodes = buttonRow.filter((node) => node !== null && node !== undefined);
  // The Undo of a labelled applied card sits after the result line.
  const trailingRowNodes = labelled ? undoButtons : [];

  const list =
    rows !== undefined ? (
      <ul aria-label={text.rows} className={LIST_CLASS}>
        {rows.map((row, index) => (
          <li key={index}>
            <span className={LIST_LABEL_CLASS}>{row.label}</span> {row.text}
          </li>
        ))}
      </ul>
    ) : options !== undefined ? (
      <ul aria-label={text.options} className={LIST_CLASS}>
        {options.map((option, index) => (
          <li key={option.id}>
            <span className={LIST_LABEL_CLASS}>{option.id}</span> {option.text}
            {index === recommendedIndex ? (
              <>
                {" · "}
                <span className={RECOMMENDED_CLASS}>{text.recommended}</span>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    ) : null;

  // A compact chip: a small pill, the recommended one with a success-toned border (iq1, D3).
  const compactChips = (running: boolean): ReactNode[] =>
    options === undefined
      ? []
      : options.map((option) => (
          <ActionButton
            key={option.id}
            label={option.id}
            pendingLabel={option.id}
            ariaLabel={`${text.pick} ${option.id}`}
            running={pick.pending && pickingId === option.id}
            locked={locked || running}
            variant="outline"
            className={`${COMPACT_CHIP_CLASS} ${
              option.recommended === true ? COMPACT_CHIP_RECOMMENDED_CLASS : ""
            }`}
            onClick={() => {
              selectOption(option.id);
            }}
          />
        ));

  const compactApproveButton =
    state === "pending" && onApply !== undefined ? (
      <ActionButton
        key="apply"
        label={text.approve}
        pendingLabel={text.approving}
        running={apply.pending}
        locked={locked}
        variant="default"
        className="h-6 px-2.5 text-xs"
        onClick={() => {
          clearErrors();
          void apply.run();
        }}
      />
    ) : null;
  const compactDenyButton =
    state === "pending" && onDeny !== undefined ? (
      <ActionButton
        key="deny"
        label={text.deny}
        pendingLabel={text.denying}
        running={deny.pending}
        locked={locked}
        variant="outline"
        className="h-6 px-2.5 text-xs"
        onClick={() => {
          clearErrors();
          void deny.run();
        }}
      />
    ) : null;

  const compactError =
    error === null || error === undefined ? null : (
      <p role="alert" className="chat-action-error text-xs text-destructive">
        {error}
      </p>
    );

  // The compact question row in a pending state: the code, then one chip per option (iq1, D3).
  if (compactQuestion && state === "pending") {
    return (
      <div
        className={COMPACT_ROW_CLASS}
        data-state={state}
        role="group"
        aria-labelledby={titleId}
        aria-busy={busy === true ? "true" : undefined}
      >
        <span id={titleId} className="sr-only">
          {title}
        </span>
        {question === undefined || question === "" ? null : (
          <span className={COMPACT_CODE_CLASS}>{question}</span>
        )}
        {onPick === undefined ? (
          <CompactChipSender question={question} register={registerAppend}>
            {(running) => compactChips(running)}
          </CompactChipSender>
        ) : (
          compactChips(false)
        )}
        {compactError}
      </div>
    );
  }

  // The answered question line (iq2, D4): success or muted dot, the code, the word and `result`.
  if (compactQuestion && (state === "applied" || state === "denied")) {
    const answered = state === "applied";
    const word = answered ? text.answered : text.denied;
    const code = question === undefined || question === "" ? "" : `${question} `;
    return (
      <div
        className={`${COMPACT_ROW_CLASS} text-xs text-muted-foreground`}
        data-state={state}
        role="group"
        aria-label={`${code}${word}`}
      >
        <span
          aria-hidden="true"
          className={`${COMPACT_DOT_CLASS} ${
            answered
              ? "bg-[color:var(--success,var(--primary))]"
              : "bg-[color:var(--muted-foreground)]"
          }`}
        />
        <span className="shrink-0">
          {code}
          {word}
        </span>
        {result === undefined || result === null ? null : (
          <>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate">{result}</span>
          </>
        )}
        {compactError}
      </div>
    );
  }

  // The closed or expired line (D6): a destructive dot, the word, the title or code, then `reason`.
  if ((compactQuestion || compactApproval) && state === "refused") {
    const lead =
      compactQuestion && question !== undefined && question !== "" ? question : title;
    return (
      <div
        className={`${COMPACT_ROW_CLASS} text-xs`}
        data-state={state}
        role="group"
        aria-label={text.refused}
      >
        <span
          aria-hidden="true"
          className={`${COMPACT_DOT_CLASS} bg-[color:var(--destructive)]`}
        />
        <span className="shrink-0 font-semibold text-[color:color-mix(in_srgb,var(--destructive)_60%,var(--foreground))]">
          {text.refused}
        </span>
        <span aria-hidden="true">·</span>
        <span className="min-w-0 truncate">{lead}</span>
        {reason === undefined || reason === null || reason.trim() === "" ? null : (
          <>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate text-muted-foreground">{reason}</span>
          </>
        )}
        {compactError}
      </div>
    );
  }

  // The compact approval line (ca1, D5): dot, the word, the title, Deny then Approve, and the call.
  if (compactApproval && state === "pending") {
    return (
      <div
        className={COMPACT_APPROVAL_CLASS}
        data-state={state}
        role="group"
        aria-labelledby={titleId}
        aria-busy={busy === true ? "true" : undefined}
      >
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`${COMPACT_DOT_CLASS} bg-[color:var(--warning,var(--primary))]`}
          />
          <span className="shrink-0 text-xs font-semibold text-[color:color-mix(in_srgb,var(--warning,var(--primary))_60%,var(--foreground))]">
            {text.needsOk}
          </span>
          <span id={titleId} className="min-w-0 flex-1 truncate text-[13px]">
            {title}
          </span>
          {compactDenyButton}
          {compactApproveButton}
        </div>
        {children === undefined || children === null ? null : (
          <div className="pl-[14px] font-mono text-xs text-muted-foreground">{children}</div>
        )}
        {compactError}
      </div>
    );
  }

  if (rowLayout) {
    return (
      <div
        className="chat-action-card my-2 flex w-[620px] max-w-full flex-col gap-1 rounded-md border bg-card px-2.5 py-1.5 text-[13px] leading-[18px]"
        data-state={state}
        data-layout="row"
        role="group"
        aria-labelledby={`${wordId} ${titleId}`}
        aria-busy={busy === true ? "true" : undefined}
      >
        <div className="flex items-center gap-2">
          <span
            id={wordId}
            className={`shrink-0 font-semibold ${
              state === "applied" ? END_LINE_CLASS.applied : "text-muted-foreground"
            }`}
          >
            {state === "applied" ? text.applied : text.denied}
            <span className="sr-only">:</span>
          </span>
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <span
            id={titleId}
            className={
              state === "denied" ? "min-w-0 flex-1 truncate text-muted-foreground" : "min-w-0 flex-1 truncate"
            }
          >
            {title}
          </span>
          {result === undefined || result === null ? null : (
            <span className="shrink-0 whitespace-nowrap text-muted-foreground">{result}</span>
          )}
          {undoButton}
        </div>
        {error === null || error === undefined ? null : (
          <p role="alert" className="chat-action-error text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className={
        labelled ? LABELLED_CARD_CLASS[state] : "chat-action-card my-2 flex flex-col gap-2 rounded-md border bg-card p-3 text-sm"
      }
      data-state={state}
      role="group"
      aria-labelledby={titleId}
      aria-busy={busy === true ? "true" : undefined}
    >
      {labelled ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={HEADER_LABEL_CLASS}>{label}</span>
          {meta === undefined || meta === null ? null : (
            <span className="text-xs text-muted-foreground">{meta}</span>
          )}
        </div>
      ) : null}
      <div id={titleId} className={labelled ? "text-sm font-semibold" : "font-medium"}>
        {title}
      </div>
      {labelled ? null : <p className="chat-action-state text-xs text-muted-foreground">{lineText}</p>}
      {list}
      {children}
      {state === "pending" && onSend !== undefined ? (
        <textarea
          aria-label={text.answer}
          placeholder={text.answer}
          rows={3}
          value={draft}
          disabled={locked}
          className={FIELD_CLASS}
          onChange={(event) => setDraft(event.target.value)}
        />
      ) : null}
      {buttonRowNodes.length === 0 ? null : (
        <div className={labelled ? "flex flex-wrap justify-end gap-2" : "flex flex-wrap gap-2"}>
          {buttonRowNodes}
        </div>
      )}
      {labelled && state !== "pending" ? (
        <p className={`chat-action-state ${END_LINE_CLASS[state]}`}>{lineText}</p>
      ) : null}
      {trailingRowNodes.length === 0 ? null : (
        <div className="flex flex-wrap justify-end gap-2">{trailingRowNodes}</div>
      )}
      {error === null || error === undefined ? null : (
        <p role="alert" className="chat-action-error text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Seconds since this row appeared, which is when the message was sent. */
function Thinking() {
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="chat-thinking my-1 text-xs text-muted-foreground">
      Thinking… {Math.floor((now - started) / 1000)}s
    </p>
  );
}

/** The dots after a streaming reply, pulsing with a stagger. */
const DOT_OPACITY = ["opacity-100", "opacity-60", "opacity-30"] as const;

function StillWriting() {
  return (
    <span aria-label="Still writing" role="status" className="flex gap-1">
      {DOT_OPACITY.map((opacity, index) => (
        <span
          key={opacity}
          className={`size-1.5 rounded-full bg-primary motion-safe:animate-pulse ${opacity}`}
          style={{ animationDelay: `${index * 150}ms` }}
        />
      ))}
    </span>
  );
}

/** Renders one message slot with the message it sits in. Only mounted when the slot is set, so an unset slot subscribes to nothing. */
function MessageSlot({ slot: Slot }: { readonly slot: ComponentType<MessageSlotProps> }) {
  const message = useAuiState((state) => state.message);
  return <Slot message={message} />;
}

/**
 * The time under a message, as ISO 8601 UTC, or null for none. A row that carries
 * `custom.time` shows that time, or nothing when it is null. Otherwise a user row shows its
 * send time, and an assistant row shows nothing while it runs, then its own time.
 */
function useMessageTime(): string | null {
  const customTime = useAuiState((state) => state.message.metadata.custom.time);
  const role = useAuiState((state) => state.message.role);
  const running = useAuiState((state) => state.message.status?.type === "running");
  const createdAt = useAuiState((state) => state.message.createdAt.getTime());
  if (customTime !== undefined) return typeof customTime === "string" ? customTime : null;
  if (role === "assistant" && running) return null;
  return new Date(createdAt).toISOString();
}

function isValidTime(iso: string): boolean {
  return !Number.isNaN(new Date(iso).getTime());
}

/** A `<time>` for an ISO time: short for the view, full as the title. */
function TimeElement({ iso, className }: { readonly iso: string; readonly className?: string }) {
  const time = new Date(iso);
  return (
    <time className={className} dateTime={iso} title={formatFullMessageTime(time)}>
      {formatMessageTime(time, new Date())}
    </time>
  );
}

/** The time line under a bubble or the parts. Renders nothing unless `showMessageTime` is on. */
function MessageTimeLine() {
  const show = useContext(ShowTimeContext);
  return show ? <MessageTimeRow /> : null;
}

function MessageTimeRow() {
  const iso = useMessageTime();
  if (iso === null || !isValidTime(iso)) return null;
  return <TimeElement iso={iso} className="chat-message-time text-xs text-muted-foreground" />;
}

/**
 * The compact marker: a rule, the icon, the time with `showMessageTime`, the text, and a rule.
 * Its text is the automatic, the manual or the idle label, by the trigger.
 */
function CompactMarker({ data }: { readonly data: unknown }) {
  const show = useContext(ShowTimeContext);
  const labels = useContext(CompactLabelsContext);
  const { trigger, time } = data as CompactData;
  const text =
    trigger === "auto" ? labels.compactAuto : trigger === "idle" ? labels.compactIdle : labels.compactManual;
  return (
    <MarkerRow
      className="chat-compact-marker"
      icon={<Minimize2 size={13} aria-hidden className="shrink-0" />}
      time={show ? time : undefined}
      text={text}
    />
  );
}

/**
 * The row of an event line: a rule, the icon, the time when given and valid, the text, and a rule.
 * The compact marker and the model change line both draw it.
 */
function MarkerRow({
  className,
  icon,
  time,
  text,
  dataChange,
}: {
  readonly className: string;
  readonly icon: ReactNode;
  readonly time?: string;
  readonly text: string;
  readonly dataChange?: string;
}) {
  return (
    <div
      role="separator"
      aria-label={text}
      data-change={dataChange}
      className={`${className} flex items-center gap-2.5 py-1 text-xs text-muted-foreground`}
    >
      {/* The rules keep 24px, so the text wraps before they close up. */}
      <span aria-hidden className="h-px min-w-6 flex-1 bg-border" />
      {/* The icon and the time keep their width, so only the text wraps. */}
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {icon}
        {time !== undefined && isValidTime(time) ? (
          <TimeElement iso={time} className="shrink-0 whitespace-nowrap font-mono text-[11px]" />
        ) : null}
        <span className="min-w-0">{text}</span>
      </span>
      <span aria-hidden className="h-px min-w-6 flex-1 bg-border" />
    </div>
  );
}

/** The data part components of the default layout: the compact marker at its place among the parts. */
const COMPACT_DATA_COMPONENTS = { by_name: { [COMPACT_PART_NAME]: CompactMarker } };

/**
 * The compact markers of a labelled reply, one row per compact part in order. They draw above the
 * reply card, outside it.
 */
function CompactRows() {
  // Select the stable content array, not a derived list (see ContextMessage).
  const content = useAuiState((state) => state.message.content);
  return (
    <>
      {content.flatMap((part, index) =>
        part.type === "data" && part.name === COMPACT_PART_NAME
          ? [<CompactMarker key={index} data={part.data} />]
          : [],
      )}
    </>
  );
}

/**
 * Whether the message is finished and all its parts are compact markers. Such a message draws the
 * marker rows only. Returns a boolean, so the store settles.
 */
function useMarkerOnly(): boolean {
  return useAuiState(
    (state) =>
      state.message.status?.type !== "running" &&
      state.message.content.length > 0 &&
      state.message.content.every(isCompactPart),
  );
}

/** The text sent to the agent, collapsed by default. Each text part is plain pre-wrapped text, with a divider between parts. It is not markdown and not a bubble. */
function ContextMessage() {
  // Select the stable content array, not a derived list: a selector that returns a new array
  // on every read never settles in the store.
  const content = useAuiState((state) => state.message.content);
  const compacted = useCompacted();
  const texts = content.flatMap((part) => (part.type === "text" ? [part.text] : []));
  return (
    <MessagePrimitive.Root className={`chat-message chat-message-context w-full ${MESSAGE_WRAP_CLASS_NAME}${compactedClassName(compacted)}`}>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Context sent to agent</summary>
        <div className="mt-2 whitespace-pre-wrap border-l pl-3">
          {texts.map((text, index) => (
            <Fragment key={index}>
              {index === 0 ? null : <hr className="my-2 border-border" />}
              <p>{text}</p>
            </Fragment>
          ))}
        </div>
      </details>
      <MessageTimeLine />
    </MessagePrimitive.Root>
  );
}

/** The speaker, and with `showMessageTime` the time after it. */
function SpeakerHeader({ speaker }: { readonly speaker: string }) {
  const show = useContext(ShowTimeContext);
  return (
    <span className="text-[11px] text-muted-foreground">
      {speaker}
      {show ? <HeaderTime /> : null}
    </span>
  );
}

function HeaderTime() {
  const iso = useMessageTime();
  if (iso === null || !isValidTime(iso)) return null;
  return (
    <>
      {" · "}
      <TimeElement iso={iso} />
    </>
  );
}

/** The "<speaker> · replying" header of a reply that is running. Shared with the starting row. */
function ReplyingLabel({ speaker }: { readonly speaker: string }) {
  return <span className="text-[11px] text-muted-foreground">{`${speaker} · replying`}</span>;
}

/** The assistant header: "replying" while the reply streams, otherwise the speaker and time. */
function LabelledAssistantHeader({ speaker }: { readonly speaker: string }) {
  const running = useAuiState((state) => state.message.status?.type === "running");
  return running ? <ReplyingLabel speaker={speaker} /> : <SpeakerHeader speaker={speaker} />;
}

/** The Remove label of a pending image. Set from the `labels` prop. */
const RemoveAttachmentLabelContext = createContext(DEFAULT_THREAD_LABELS.removeAttachment);

/** The compact marker texts. Set from the `labels` prop, as RemoveAttachmentLabelContext is. */
const CompactLabelsContext = createContext<Pick<ThreadLabels, "compactAuto" | "compactManual" | "compactIdle">>({
  compactAuto: DEFAULT_THREAD_LABELS.compactAuto,
  compactManual: DEFAULT_THREAD_LABELS.compactManual,
  compactIdle: DEFAULT_THREAD_LABELS.compactIdle,
});

/** The fields of a compact data part. */
interface CompactData {
  readonly trigger?: string;
  readonly time?: string;
}

/** Whether a message part is a compact data part. */
function isCompactPart(part: { readonly type: string; readonly name?: string }): boolean {
  return part.type === "data" && part.name === COMPACT_PART_NAME;
}

/** The index of the last message with a compact part, or -1 for none. */
function lastCompactIndex(messages: readonly ThreadMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index]?.content.some(isCompactPart)) return index;
  }
  return -1;
}

/**
 * Whether this message is before the newest compact marker, so it draws faded.
 * Both selectors return numbers, so the store settles.
 */
function useCompacted(): boolean {
  const compactIndex = useAuiState((state) => lastCompactIndex(state.thread.messages));
  const index = useAuiState((state) => state.message.index);
  return index < compactIndex;
}

/** The classes a faded message adds to its root. Empty for a message that is not faded, so its class is unchanged. */
function compactedClassName(compacted: boolean): string {
  return compacted ? " chat-message-compacted opacity-45" : "";
}

/**
 * An object URL of the file, created when the file is shown and revoked when it is not.
 * The URL is made in an effect, so a StrictMode remount makes a new one.
 */
function useObjectUrl(file: File | undefined): string | undefined {
  const [url, setUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (file === undefined) return;
    const next = URL.createObjectURL(file);
    // The URL is an external resource. Set in the effect so a StrictMode remount makes a new one.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

/** One pending image in the composer: a 64px thumbnail with a Remove button. */
function ComposerImage() {
  const attachment = useAuiState((state) => state.attachment);
  const url = useObjectUrl(attachment?.file);
  const removeLabel = useContext(RemoveAttachmentLabelContext);
  return (
    <div className="chat-attachment relative size-16 shrink-0 overflow-hidden rounded-md border bg-muted">
      {url === undefined ? null : (
        <img src={url} alt={attachment?.name ?? ""} className="size-full object-cover" />
      )}
      <AttachmentPrimitive.Remove
        aria-label={removeLabel}
        className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-background/80 text-foreground"
      >
        <X className="size-3" aria-hidden />
      </AttachmentPrimitive.Remove>
    </div>
  );
}

const COMPOSER_ATTACHMENT_COMPONENTS = { Image: ComposerImage };

/** One sent image: a link to the image, at most 160px tall and 240px wide. */
function MessageImage() {
  const attachment = useAuiState((state) => state.attachment);
  const image = attachment?.content?.find((part) => part.type === "image");
  if (image?.type !== "image") return null;
  return (
    <a href={image.image} target="_blank" rel="noreferrer" className="chat-message-image-link block">
      <img
        src={image.image}
        alt={attachment?.name ?? ""}
        className="chat-message-image max-h-40 max-w-60 rounded-md border object-contain"
      />
    </a>
  );
}

const MESSAGE_ATTACHMENT_COMPONENTS = { Image: MessageImage };

/** The images of a user message, above its text. Renders nothing for a message without images. */
function MessageImages() {
  const count = useAuiState((state) => (state.message.attachments ?? []).length);
  if (count === 0) return null;
  return (
    <div className="chat-message-images flex flex-wrap gap-1.5 pb-1.5">
      <MessagePrimitive.Attachments components={MESSAGE_ATTACHMENT_COMPONENTS} />
    </div>
  );
}

/** The labelled assistant card's classes. A running reply adds `border-primary/40`. */
const LABELLED_CARD_CLASS_NAME = `chat-message-card flex min-w-0 flex-col gap-1 rounded-[10px] border bg-background px-3 py-2.5 text-sm ${INLINE_CODE_WRAP_CLASS_NAME} ${MESSAGE_WRAP_CLASS_NAME}`;

/** A model or effort change above a user message: its kind, and the old and new pair text. */
interface ModelChange {
  readonly kind: "model" | "effort";
  readonly from: string;
  readonly to: string;
}

/** The stamped pair of an operator message, or null when either field is not a string. */
function stampedPair(message: ThreadMessage): { readonly model: string; readonly effort: string } | null {
  const { model, effort } = message.metadata.custom;
  return typeof model === "string" && typeof effort === "string" ? { model, effort } : null;
}

/** An operator message: a user row that is not a context row. */
function isOperatorMessage(message: ThreadMessage): boolean {
  return message.role === "user" && message.metadata.custom.kind !== CONTEXT_KIND;
}

/**
 * The change above the message at `index`, as a JSON string of `[kind, from, to]`, or "" for none.
 * A string, not an object, so the store settles (R2).
 */
function modelChangeKeyAt(messages: readonly ThreadMessage[], index: number): string {
  const current = messages[index];
  if (current === undefined || !isOperatorMessage(current)) return "";
  const pair = stampedPair(current);
  if (pair === null) return "";
  for (let earlierIndex = index - 1; earlierIndex >= 0; earlierIndex--) {
    const earlier = messages[earlierIndex];
    if (earlier === undefined || !isOperatorMessage(earlier)) continue;
    const before = stampedPair(earlier);
    if (before === null) return "";
    if (before.model === pair.model && before.effort === pair.effort) return "";
    const kind = before.model === pair.model ? "effort" : "model";
    return JSON.stringify([kind, `${before.model} · ${before.effort}`, `${pair.model} · ${pair.effort}`]);
  }
  return "";
}

/** The model or effort change above this message, or null. Off, or no change, it is null. */
function useModelChangeLine(): ModelChange | null {
  const on = useContext(ModelChangeLineContext);
  const key = useAuiState((state) =>
    on ? modelChangeKeyAt(state.thread.messages, state.message.index) : "",
  );
  if (key === "") return null;
  const [kind, from, to] = JSON.parse(key) as [ModelChange["kind"], string, string];
  return { kind, from, to };
}

/**
 * The line above a user message whose stamped pair differs from the previous operator message. A
 * model change names both pairs and drops the cache; an effort change keeps it.
 */
function ModelChangeLine({ change }: { readonly change: ModelChange }) {
  const show = useContext(ShowTimeContext);
  const iso = useMessageTime();
  const isModel = change.kind === "model";
  const text = isModel
    ? `Model changed from ${change.from} to ${change.to}. The next reply re-reads this chat without cache.`
    : `Effort changed from ${change.from} to ${change.to}. The cache is kept.`;
  const dotClass = isModel
    ? "bg-[color:var(--warning,var(--primary))]"
    : "bg-[color:var(--success,var(--primary))]";
  return (
    <MarkerRow
      className="chat-model-change-line"
      icon={<span aria-hidden className={`size-1.5 shrink-0 rounded-full ${dotClass}`} />}
      time={show && iso !== null ? iso : undefined}
      text={text}
      dataChange={change.kind}
    />
  );
}

/**
 * The root of a user message. Without a line it is the old column (`identity column`). With a line
 * the root spans the thread and holds the line, and the column moves into an inner wrapper, as a
 * reply with a compact marker does.
 */
function UserMessageRoot({
  identity,
  column,
  change,
  children,
}: {
  readonly identity: string;
  readonly column: string;
  readonly change: ModelChange | null;
  readonly children: ReactNode;
}) {
  const compacted = useCompacted();
  const tail = `${MESSAGE_WRAP_CLASS_NAME}${compactedClassName(compacted)}`;
  if (change === null) {
    return <MessagePrimitive.Root className={`${identity} ${column} ${tail}`}>{children}</MessagePrimitive.Root>;
  }
  return (
    <MessagePrimitive.Root className={`${identity} flex w-full flex-col gap-1 ${tail}`}>
      <ModelChangeLine change={change} />
      <div className={`${column} ${MESSAGE_WRAP_CLASS_NAME}`}>{children}</div>
    </MessagePrimitive.Root>
  );
}

/** A user message in the labelled layout: a muted box with the speaker header and the parts. */
function LabelledUserMessage({ speaker }: { readonly speaker: string }) {
  const { UserMessageHeader, UserMessageFooter } = useThreadSlots();
  const change = useModelChangeLine();
  return (
    <UserMessageRoot identity="chat-message chat-message-user" column="ml-auto flex max-w-[78%] flex-col gap-1" change={change}>
      {UserMessageHeader ? <MessageSlot slot={UserMessageHeader} /> : null}
      <div className="flex min-w-0 flex-col gap-1 rounded-[10px] bg-muted px-3 py-2.5 text-sm">
        <SpeakerHeader speaker={speaker} />
        <MessageImages />
        <div className="whitespace-pre-wrap">
          <MessagePrimitive.Parts />
        </div>
      </div>
      {UserMessageFooter ? <MessageSlot slot={UserMessageFooter} /> : null}
    </UserMessageRoot>
  );
}

/**
 * The markdown source of a settled reply: its text parts joined by a blank line, as assistant-ui
 * copies them. Empty while the reply runs or has no text part.
 */
function replyMarkdown(state: { readonly message: ThreadMessage }): string {
  if (state.message.status?.type === "running") return "";
  return state.message.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n");
}

/** The Copy reply button under a finished reply. It draws nothing for a reply with no text. */
function ReplyCopy() {
  const text = useAuiState(replyMarkdown);
  const labels = useContext(CodeBlockLabelsContext);
  const { copied, copy } = useCopied();
  if (text === "") return null;
  return (
    <div className="mt-0.5 flex gap-1.5">
      <CopyButton
        text={text}
        className={`${COPY_BUTTON_CLASS_NAME} px-1.5 text-muted-foreground`}
        variant="ghost"
        idleText={labels.copyReply}
        idleName={labels.copyReply}
        copiedText={labels.copied}
        copied={copied}
        onCopy={copy}
      />
    </div>
  );
}

/**
 * An assistant message in the labelled layout: a bordered card with the header, the text and the
 * fallback tools inside it, and the `toolsByName` tools below it. A `toolsInCard` tool draws inside
 * the card instead, at its part position. A tool with a registered tool UI draws inside the card at
 * its part position, never below it. The card is always drawn, so a streaming reply shows its
 * header and dots before the first text arrives.
 */
function LabelledAssistantMessage({
  speaker,
  toolsByName,
}: {
  readonly speaker: string;
  readonly toolsByName: ToolsByName | undefined;
}) {
  const toolsInCard = useContext(ToolsInCardContext);
  const { AssistantMessageHeader, AssistantMessageFooter, copyAndHighlight, groupTools } = useThreadSlots();
  const running = useAuiState((state) => state.message.status?.type === "running");
  const markerOnly = useMarkerOnly();
  const compacted = useCompacted();
  // A reply with a compact marker spans the thread, so the marker rules have room.
  const hasCompact = useAuiState((state) => state.message.content.some(isCompactPart));
  // Inside the card, a by-name tool draws nothing, unless it is in `toolsInCard`. Then it draws its own component.
  const cardTools = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(toolsByName ?? {})
          .filter(([, component]) => component !== undefined)
          .map(([name, component]) => [name, toolsInCard?.has(name) ? component : NoTool]),
      ),
    [toolsByName, toolsInCard],
  );
  const groupBy = useToolGroupBy(toolsByName);
  const cardClassName = `${LABELLED_CARD_CLASS_NAME}${running ? " border-primary/40" : ""}`;
  const body = (
    <>
      {AssistantMessageHeader && !markerOnly ? <MessageSlot slot={AssistantMessageHeader} /> : null}
      {markerOnly ? null : (
        <div className={cardClassName}>
          <LabelledAssistantHeader speaker={speaker} />
          {groupTools === true ? (
            <MessagePrimitive.GroupedParts groupBy={groupBy} indicator="never">
              {({ part, children }) => {
                switch (part.type) {
                  case "group-tools":
                    return <ToolGroup indices={part.indices}>{children}</ToolGroup>;
                  case "text":
                    return <AssistantText />;
                  case "tool-call": {
                    if (part.toolUI !== null) return part.toolUI;
                    const Tool = cardTools[part.toolName];
                    return Tool === undefined ? <ToolLine {...part} /> : <Tool {...part} />;
                  }
                  default:
                    return null;
                }
              }}
            </MessagePrimitive.GroupedParts>
          ) : (
            <MessagePrimitive.Parts
              components={{ Text: AssistantText, tools: { by_name: cardTools, Fallback: ToolLine } }}
            />
          )}
          {running ? <StillWriting /> : null}
        </div>
      )}
      <MessagePrimitive.Parts
        components={{
          Text: NoText,
          tools: { Override: BelowCardTool },
        }}
      />
      {copyAndHighlight === true && !markerOnly ? <ReplyCopy /> : null}
      {AssistantMessageFooter && !markerOnly ? <MessageSlot slot={AssistantMessageFooter} /> : null}
    </>
  );
  if (!hasCompact) {
    return (
      <MessagePrimitive.Root className={`chat-message chat-message-assistant mr-auto flex max-w-[86%] flex-col gap-2 text-sm leading-relaxed ${MESSAGE_WRAP_CLASS_NAME}${compactedClassName(compacted)}`}>
        {body}
      </MessagePrimitive.Root>
    );
  }
  // The root spans the thread. The markers draw in it at full width, and the rest keeps the 86% column
  // in an inner wrapper, so the card looks as before. A marker-only message has no wrapper.
  return (
    <MessagePrimitive.Root className={`chat-message chat-message-assistant flex w-full flex-col gap-2 text-sm leading-relaxed ${MESSAGE_WRAP_CLASS_NAME}${compactedClassName(compacted)}`}>
      <CompactRows />
      {markerOnly ? null : (
        <div className={`mr-auto flex max-w-[86%] flex-col gap-2 ${MESSAGE_WRAP_CLASS_NAME}`}>{body}</div>
      )}
    </MessagePrimitive.Root>
  );
}

const EVENT_TONE_CLASS: Record<ChatEventTone, string> = {
  warning: "bg-[color:var(--warning,var(--primary))]",
  success: "bg-[color:var(--success,var(--primary))]",
  destructive: "bg-destructive",
  muted: "bg-muted-foreground",
  primary: "bg-primary",
};

/** A user message rendered as a plain board-style event row: dot, optional time, and text parts, with no bubble or speaker. */
function EventMessage({ tone }: { readonly tone: ChatEventTone }) {
  const show = useContext(ShowTimeContext);
  const iso = useMessageTime();
  const compacted = useCompacted();
  return (
    <MessagePrimitive.Root
      className={`chat-message chat-message-event ${MESSAGE_WRAP_CLASS_NAME}${compactedClassName(compacted)} flex w-full items-center gap-2 text-xs text-muted-foreground`}
    >
      <span aria-hidden data-tone={tone} className={`size-2 shrink-0 rounded-full ${EVENT_TONE_CLASS[tone]}`} />
      {show && iso !== null && isValidTime(iso) ? (
        <TimeElement iso={iso} className="shrink-0 whitespace-nowrap font-mono text-[11px]" />
      ) : null}
      <MessagePrimitive.Parts />
    </MessagePrimitive.Root>
  );
}

function UserMessage() {
  const { UserMessageHeader, UserMessageFooter } = useThreadSlots();
  const kind = useAuiState((state) => state.message.metadata.custom.kind);
  const userEventRow = useContext(UserEventRowContext);
  const eventTone = useAuiState((state) => (userEventRow ? userEventRow(state.message) : null));
  const speakers = useContext(SpeakersContext);
  const change = useModelChangeLine();
  if (kind === CONTEXT_KIND) return <ContextMessage />;
  if (eventTone != null) return <EventMessage tone={eventTone} />;
  if (speakers !== undefined) return <LabelledUserMessage speaker={speakers.user} />;
  return (
    <UserMessageRoot identity="chat-message" column="ml-auto flex max-w-[85%] flex-col items-end gap-1" change={change}>
      {UserMessageHeader ? <MessageSlot slot={UserMessageHeader} /> : null}
      <div className="chat-message-user rounded-2xl bg-muted px-3.5 py-2 text-sm whitespace-pre-wrap">
        <MessageImages />
        <MessagePrimitive.Parts />
      </div>
      <MessageTimeLine />
      {UserMessageFooter ? <MessageSlot slot={UserMessageFooter} /> : null}
    </UserMessageRoot>
  );
}

function AssistantMessage() {
  const { AssistantMessageHeader, AssistantMessageFooter, copyAndHighlight, groupTools } = useThreadSlots();
  // The row shows from the send until a part other than a compact marker arrives.
  const waiting = useAuiState(
    (state) =>
      state.message.status?.type === "running" && state.message.content.every(isCompactPart),
  );
  const markerOnly = useMarkerOnly();
  const compacted = useCompacted();
  const toolsByName = useContext(ToolsByNameContext);
  const speakers = useContext(SpeakersContext);
  const groupBy = useToolGroupBy(toolsByName);
  if (speakers !== undefined) {
    return <LabelledAssistantMessage speaker={speakers.assistant} toolsByName={toolsByName} />;
  }
  const tools = { ...(toolsByName === undefined ? {} : { by_name: toolsByName }), Fallback: ToolLine };
  return (
    <MessagePrimitive.Root
      className={`chat-message chat-message-assistant text-sm leading-relaxed ${INLINE_CODE_WRAP_CLASS_NAME} ${MESSAGE_WRAP_CLASS_NAME}${compactedClassName(compacted)}`}
    >
      {AssistantMessageHeader && !markerOnly ? <MessageSlot slot={AssistantMessageHeader} /> : null}
      {waiting ? <Thinking /> : null}
      {groupTools === true ? (
        <MessagePrimitive.GroupedParts groupBy={groupBy} indicator="never">
          {({ part, children }) => {
            switch (part.type) {
              case "group-tools":
                return <ToolGroup indices={part.indices}>{children}</ToolGroup>;
              case "text":
                return <AssistantText />;
              case "tool-call": {
                if (part.toolUI !== null) return part.toolUI;
                const Tool = toolsByName?.[part.toolName];
                return Tool === undefined ? <ToolLine {...part} /> : <Tool {...part} />;
              }
              case "data":
                return part.name === COMPACT_PART_NAME ? <CompactMarker data={part.data} /> : null;
              default:
                return null;
            }
          }}
        </MessagePrimitive.GroupedParts>
      ) : (
        <MessagePrimitive.Parts
          components={{ Text: AssistantText, tools, data: COMPACT_DATA_COMPONENTS }}
        />
      )}
      {markerOnly ? null : <MessageTimeLine />}
      {copyAndHighlight === true && !markerOnly ? <ReplyCopy /> : null}
      {AssistantMessageFooter && !markerOnly ? <MessageSlot slot={AssistantMessageFooter} /> : null}
    </MessagePrimitive.Root>
  );
}

/**
 * The running row of a turn that has no message yet, drawn while `startingTurn` is on. It is not
 * a runtime message. It gives way to a running assistant message at the same place, so the reply
 * streams into that message with no second row.
 */
function StartingTurnRow() {
  // Two primitive selectors, not one that returns an array or object: those never settle in the store.
  const lastRole = useAuiState((state) => state.thread.messages.at(-1)?.role);
  const lastStatus = useAuiState((state) => state.thread.messages.at(-1)?.status?.type);
  const speakers = useContext(SpeakersContext);
  if (lastRole === "assistant" && lastStatus === "running") return null;
  if (speakers === undefined) {
    return (
      <div className={`chat-message chat-message-assistant chat-message-starting text-sm leading-relaxed ${MESSAGE_WRAP_CLASS_NAME}`}>
        <Thinking />
      </div>
    );
  }
  return (
    <div className={`chat-message chat-message-assistant chat-message-starting mr-auto flex max-w-[86%] flex-col gap-2 text-sm leading-relaxed ${MESSAGE_WRAP_CLASS_NAME}`}>
      <div className={`${LABELLED_CARD_CLASS_NAME} border-primary/40`}>
        <ReplyingLabel speaker={speakers.assistant} />
        <StillWriting />
      </div>
    </div>
  );
}

/** Placeholder rows while the stored session is read back after a reload. */
function ChatSkeleton() {
  return (
    <div className="chat-skeleton flex flex-col gap-3" role="status" aria-label="Loading the chat">
      <Skeleton className="ml-auto h-9 w-2/3 rounded-2xl" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

/** The wait line above the composer. Position 1 is next, so it names the runs ahead of it. */
function QueuedStatus({ position }: { readonly position: number }) {
  const text =
    position > 1 ? `Waiting for a free slot (${position - 1} ahead)` : "Waiting for a free slot";
  return (
    <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      {text}
    </p>
  );
}

/**
 * A notice that a turn is running elsewhere, with a Stop button. The app renders it above the
 * thread, because the item does not know about the run. `box` is a bordered box with an outline
 * Stop button, and `strip` is a full-width bar with a destructive Stop button.
 */
export function RemoteTurnNotice({
  label,
  startedAt,
  placement = "box",
  onStop,
  stoppingLabel = DEFAULT_THREAD_LABELS.stopping,
}: {
  /** The notice text. */
  readonly label: string;
  /** The ISO time the turn started. When it is a string, " Started <time>." follows the label. */
  readonly startedAt?: string | null;
  /** `box` (default) or `strip`. Each keeps its own classes. */
  readonly placement?: "box" | "strip";
  /** Called when the Stop button is pressed. A returned Promise keeps the button pending until it settles. */
  readonly onStop: () => void | Promise<unknown>;
  /** The Stop button's text while `onStop` is pending. */
  readonly stoppingLabel?: string;
}) {
  const stop = usePendingAction(() => onStop());
  const started =
    typeof startedAt === "string" ? ` Started ${new Date(startedAt).toLocaleTimeString()}.` : "";
  const text = (
    <p role="status" className="text-muted-foreground">
      {label}
      {started}
    </p>
  );
  const alert =
    stop.error === null ? null : (
      <p role="alert" className="chat-action-error text-xs text-destructive">
        {stop.error}
      </p>
    );
  const stopProps = {
    type: "button" as const,
    size: "sm" as const,
    disabled: stop.pending,
    "aria-busy": stop.pending ? ("true" as const) : undefined,
    onClick: () => {
      void stop.run();
    },
  };
  const stopLabel = stop.pending ? (
    <>
      <PendingSpinner />
      {stoppingLabel}
    </>
  ) : (
    "Stop"
  );
  if (placement === "strip") {
    return (
      <div className="flex items-center justify-between gap-2 border-b p-3 text-sm">
        {text}
        {alert}
        <Button
          {...stopProps}
          variant="outline"
          className="border-destructive bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          {stopLabel}
        </Button>
      </div>
    );
  }
  return (
    <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
      {text}
      {alert}
      <Button {...stopProps} variant="outline">
        {stopLabel}
      </Button>
    </div>
  );
}

/** The model and effort the picker shows. The app keeps the value and sends it with each turn. */
export interface ChatModelChoice {
  readonly model: string;
  readonly effort: string;
  /** The coding harness of the model. Set in grouped mode (`harnesses`), unset in flat mode. */
  readonly harness?: string;
}

/** One model of a coding harness, with its own effort levels. Empty `efforts`: no effort. */
export interface ChatHarnessModel {
  readonly model: string;
  readonly efforts: readonly string[];
}

/** One coding harness and its models. `label` is the group heading; unset, `harness` is. */
export interface ChatHarnessGroup {
  readonly harness: string;
  readonly label?: string;
  readonly models: readonly ChatHarnessModel[];
}

/** A controlled model and effort picker, drawn in the composer. */
export interface ChatModelPicker {
  /**
   * The model names to choose from. Required when `harnesses` is unset. Ignored when it is set.
   */
  readonly models?: readonly string[];
  /**
   * The effort levels to choose from. Required when `harnesses` is unset. Ignored when it is set.
   */
  readonly efforts?: readonly string[];
  /**
   * Grouped mode, when non-empty: the models of each coding harness, each with its own efforts.
   * The value must name a listed model. Each change reports `harness`, `model` and `effort`.
   */
  readonly harnesses?: readonly ChatHarnessGroup[];
  /** The current choice. */
  readonly value: ChatModelChoice;
  /** Inline selects: called on each change. Dialog mode: called once, on confirm. */
  readonly onChange: (value: ChatModelChoice) => void;
  /** `"selects"` (default) draws two selects. `"dialog"` draws a button that opens a dialog. */
  readonly mode?: "selects" | "dialog";
  /** The chat's token count so far. Dialog mode names it in the model-change warning. */
  readonly tokens?: number;
}

/** The cost line of a chat: the model and the cost so far, in US dollars. */
export interface ChatTotal {
  readonly model: string;
  readonly costUsd: number;
  /** The effort level, for example "high". */
  readonly effort?: string;
  /** The tokens used so far. */
  readonly tokens?: number;
}

/** One token count in short form: "950", "6k", "48.2k", "1M". Below 999,950 the thousands. */
function formatTokenCount(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 999_950) return `${(tokens / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/**
 * The cost line: "Opus · high effort · 48.2k tokens · $0.84". Segments are the model, the effort
 * when it is a non-empty string, the tokens when they are a number, and the cost.
 */
export function formatChatTotal(total: ChatTotal): string {
  const segments: string[] = [total.model];
  if (total.effort !== undefined && total.effort !== "") segments.push(`${total.effort} effort`);
  if (total.tokens !== undefined) {
    segments.push(
      total.tokens === 1 ? "1 token" : `${formatTokenCount(total.tokens)} tokens`,
    );
  }
  segments.push(`$${total.costUsd.toFixed(2)}`);
  return segments.join(" · ");
}

/** A token count phrase for the warning: "48.2k tokens", "1 token". */
function formatTokenPhrase(tokens: number): string {
  return tokens === 1 ? "1 token" : `${formatTokenCount(tokens)} tokens`;
}

/** One model of the grouped picker, with the option key the selects use for it. */
interface HarnessOption {
  /** `"<group index>:<model index>"`: unique even when two harnesses list one model name. */
  readonly key: string;
  readonly harness: string;
  readonly label: string;
  readonly model: string;
  readonly efforts: readonly string[];
}

/** The grouped picker as drawn. Groups with no models are left out. */
interface HarnessList {
  readonly groups: readonly { readonly label: string; readonly options: readonly HarnessOption[] }[];
  readonly options: readonly HarnessOption[];
}

/** The grouped picker's options. An unset or empty `harnesses` gives no options. */
function harnessList(harnesses: readonly ChatHarnessGroup[] | undefined): HarnessList {
  const groups: { label: string; options: HarnessOption[] }[] = [];
  const options: HarnessOption[] = [];
  (harnesses ?? []).forEach((group, groupIndex) => {
    const label = group.label ?? group.harness;
    const groupOptions = group.models.map((entry, modelIndex) => ({
      key: `${groupIndex}:${modelIndex}`,
      harness: group.harness,
      label,
      model: entry.model,
      efforts: entry.efforts,
    }));
    if (groupOptions.length > 0) groups.push({ label, options: groupOptions });
    options.push(...groupOptions);
  });
  return { groups, options };
}

/** The option a choice names. An unset `harness` matches the first group that lists the model. */
function findOption(
  options: readonly HarnessOption[],
  choice: ChatModelChoice,
): HarnessOption | undefined {
  return options.find(
    (option) =>
      option.model === choice.model &&
      (choice.harness === undefined || option.harness === choice.harness),
  );
}

/**
 * The choice for a model pick. The effort is kept when the model lists it, else it becomes the
 * model's first effort, else "" when the model lists none.
 */
function modelPickChoice(option: HarnessOption, effort: string): ChatModelChoice {
  const kept = option.efforts.includes(effort) ? effort : (option.efforts[0] ?? "");
  return { harness: option.harness, model: option.model, effort: kept };
}

/** The pick text in dialog mode: "Claude Code · opus · high". Empty parts are left out. */
function harnessPickText(label: string | undefined, model: string, effort: string): string {
  return [label, model, effort]
    .filter((part): part is string => part !== undefined && part !== "")
    .join(" · ");
}

/**
 * The model and effort switch: a button with the pair that opens a dialog. The draft starts from
 * `value` on each open. Confirm calls `onChange` once with the draft, and Cancel, Esc and an
 * outside click call nothing.
 */
function ModelSwitch({ picker, inBar = false }: { readonly picker: ChatModelPicker; readonly inBar?: boolean }) {
  const titleId = useId();
  const modelId = useId();
  const effortId = useId();
  const { value, onChange, tokens } = picker;
  const grouped = picker.harnesses !== undefined && picker.harnesses.length > 0;
  const list = harnessList(picker.harnesses);
  const models = picker.models ?? [];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const valueOption = grouped ? findOption(list.options, value) : undefined;
  const draftOption = grouped ? findOption(list.options, draft) : undefined;
  const efforts = grouped ? (draftOption?.efforts ?? []) : (picker.efforts ?? []);
  const modelChanged = grouped
    ? draftOption?.harness !== valueOption?.harness || draft.model !== value.model
    : draft.model !== value.model;
  const effortChanged = draft.effort !== value.effort;
  const pair = grouped
    ? harnessPickText(valueOption?.label ?? value.harness, value.model, value.effort)
    : `${value.model} · ${value.effort}`;
  const reread =
    tokens === undefined
      ? "The next reply re-reads this whole chat without cache."
      : `The next reply re-reads this whole chat, ${formatTokenPhrase(tokens)}, without cache.`;
  const confirmLabel = modelChanged
    ? `Switch to ${draft.model}`
    : effortChanged
      ? `Use ${draft.effort} effort`
      : "No change";
  const selectClass = (changed: boolean) =>
    `h-[34px] w-full rounded-md border bg-transparent px-2 text-xs text-foreground ${changed ? "border-primary" : "border-input"}`;
  const onOpenChange = (next: boolean) => {
    // Grouped mode names the harness on the draft, so a value without one gets its group's.
    if (next) setDraft(valueOption === undefined ? value : { ...value, harness: valueOption.harness });
    setOpen(next);
  };
  const confirm = () => {
    onChange(draft);
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {/* The options row is the anchor, so the dialog opens at the composer's right. */}
      <Popover.Anchor asChild>
        <div
          className={
            inBar
              ? "chat-composer-options flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
              : "chat-composer-options flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
          }
        >
          <Popover.Trigger asChild>
            <Button
              type="button"
              variant={inBar ? "ghost" : "outline"}
              aria-label={`Model and effort: ${pair}. Change`}
              className={
                inBar
                  ? "h-6 max-w-[10rem] min-w-0 shrink gap-[5px] px-2 has-[>svg]:px-2 font-mono text-[11px] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground data-[state=open]:bg-foreground/[0.07]"
                  : "h-7 gap-1.5 px-2.5 text-xs text-muted-foreground data-[state=open]:border-primary data-[state=open]:bg-primary/5"
              }
            >
              <span
                className={
                  inBar ? "min-w-0 truncate font-mono text-[11px] text-foreground" : "font-mono text-[11px] text-foreground"
                }
              >
                {pair}
              </span>
              {open ? (
                <ChevronUp className="size-3" aria-hidden />
              ) : (
                <ChevronDown className="size-3" aria-hidden />
              )}
            </Button>
          </Popover.Trigger>
        </div>
      </Popover.Anchor>
      <Popover.Content
        side="top"
        align={inBar ? "start" : "end"}
        sideOffset={8}
        aria-labelledby={titleId}
        className="chat-model-switch z-50 flex w-[400px] max-w-[calc(100vw-32px)] flex-col gap-3 rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-lg outline-none"
      >
        <div className="flex flex-col gap-1">
          <p id={titleId} className="text-sm font-semibold">
            Change model for this chat
          </p>
          <p className="text-xs text-muted-foreground">
            {`Now: ${pair}. Applies from your next message.`}
          </p>
        </div>
        <div className="flex gap-2.5">
          <div className="flex flex-1 basis-[120px] flex-col gap-1">
            <label htmlFor={modelId} className="text-xs text-muted-foreground">
              Model
            </label>
            <select
              id={modelId}
              className={selectClass(modelChanged)}
              value={grouped ? (draftOption?.key ?? "") : draft.model}
              onChange={(event) => {
                if (!grouped) {
                  const model = event.target.value;
                  setDraft((current) => ({ ...current, model }));
                  return;
                }
                const next = list.options.find((option) => option.key === event.target.value);
                if (next !== undefined) {
                  setDraft((current) => modelPickChoice(next, current.effort));
                }
              }}
            >
              {grouped
                ? list.groups.map((group, index) => (
                    <optgroup key={index} label={group.label}>
                      {group.options.map((option) => (
                        <option key={option.key} value={option.key}>
                          {option.model}
                        </option>
                      ))}
                    </optgroup>
                  ))
                : models.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
            </select>
          </div>
          {!grouped || efforts.length > 0 ? (
            <div className="flex flex-1 basis-[120px] flex-col gap-1">
              <label htmlFor={effortId} className="text-xs text-muted-foreground">
                Effort
              </label>
              <select
                id={effortId}
                className={selectClass(effortChanged)}
                value={draft.effort}
                onChange={(event) => {
                  const effort = event.target.value;
                  setDraft((current) => ({ ...current, effort }));
                }}
              >
                {efforts.map((effort) => (
                  <option key={effort} value={effort}>
                    {effort}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        {modelChanged ? (
          <div
            role="alert"
            className="flex gap-2.5 rounded-lg border border-[color:var(--warning,var(--primary))] bg-[color:color-mix(in_srgb,var(--warning,var(--primary))_10%,transparent)] px-3 py-2.5 text-[13px] leading-[19px] text-foreground"
          >
            <TriangleAlert
              className="mt-0.5 size-4 shrink-0 text-[color:var(--warning,var(--primary))]"
              aria-hidden
            />
            <p>
              <strong className="font-semibold">A model switch drops the cache.</strong>{" "}
              {reread} It is slower and costs more. Replies after it are cached again.
            </p>
          </div>
        ) : effortChanged ? (
          <div
            role="status"
            className="flex gap-2.5 rounded-lg border bg-muted px-3 py-2.5 text-[13px] leading-[19px] text-foreground"
          >
            <Check
              className="mt-0.5 size-4 shrink-0 text-[color:var(--success,var(--primary))]"
              aria-hidden
            />
            <p>An effort change keeps the cache. It applies from your next message.</p>
          </div>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!modelChanged && !effortChanged}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}

/** The composer's density. `compact` tightens the thread and the composer spacing. */
export type ThreadDensity = "comfortable" | "compact";

/** The model and effort selects. Each change keeps the other field. */
function ModelPicker({ picker, inBar = false }: { readonly picker: ChatModelPicker; readonly inBar?: boolean }) {
  const modelId = useId();
  const effortId = useId();
  const { value, onChange } = picker;
  const grouped = picker.harnesses !== undefined && picker.harnesses.length > 0;
  const list = harnessList(picker.harnesses);
  const option = grouped ? findOption(list.options, value) : undefined;
  const efforts = grouped ? (option?.efforts ?? []) : (picker.efforts ?? []);
  const labelClass = inBar ? "sr-only" : undefined;
  const selectClass = inBar
    ? "h-6 min-w-0 rounded-md border border-input bg-transparent px-2 py-0 text-[11px] text-foreground"
    : "rounded-md border border-input bg-transparent px-2 py-1 text-xs text-foreground";
  return (
    <div
      className={
        inBar
          ? "chat-composer-options flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
          : "chat-composer-options flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
      }
    >
      <div className={inBar ? "flex min-w-0 items-center gap-1.5" : "flex items-center gap-1.5"}>
        <label htmlFor={modelId} className={labelClass}>
          Model
        </label>
        <select
          id={modelId}
          className={selectClass}
          value={grouped ? (option?.key ?? "") : value.model}
          onChange={(event) => {
            if (!grouped) {
              onChange({ model: event.target.value, effort: value.effort });
              return;
            }
            const next = list.options.find((entry) => entry.key === event.target.value);
            if (next !== undefined) onChange(modelPickChoice(next, value.effort));
          }}
        >
          {grouped
            ? list.groups.map((group, index) => (
                <optgroup key={index} label={group.label}>
                  {group.options.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {entry.model}
                    </option>
                  ))}
                </optgroup>
              ))
            : (picker.models ?? []).map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
        </select>
      </div>
      {!grouped || efforts.length > 0 ? (
        <div className={inBar ? "flex min-w-0 items-center gap-1.5" : "flex items-center gap-1.5"}>
          <label htmlFor={effortId} className={labelClass}>
            Effort
          </label>
          <select
            id={effortId}
            className={selectClass}
            value={value.effort}
            onChange={(event) => {
              const effort = event.target.value;
              if (!grouped) {
                onChange({ model: value.model, effort });
              } else if (option !== undefined) {
                onChange({ harness: option.harness, model: option.model, effort });
              }
            }}
          >
            {efforts.map((effort) => (
              <option key={effort} value={effort}>
                {effort}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}

const DEFAULT_CONTENT_MEASURE_PX = 780;

/**
 * The thread and composer. The send button is hidden while a run is active, Stop shows instead.
 * While `restoring`, a skeleton replaces the messages and the composer is disabled.
 * `emptyText` shows until the first message, and `placeholder` is the composer's placeholder.
 * The slot props add optional parts around the messages and the composer. Unset, they render nothing.
 * `readOnly` drops the composer, for a transcript that cannot take a new message.
 * `disabled` disables the composer without a skeleton, for a turn this view does not stream.
 * `onStop` runs when the Stop button is pressed, in addition to the run's own cancel. It is a
 * pending action: see `onStop` on the props.
 * `toolsByName` renders a tool call by its name. Other tools keep the default tool line.
 * `toolsInCard` lists the `toolsByName` tools that draw inside the reply card with `speakers`.
 * `footer` renders after the last message, inside the scroll area. Not rendered while restoring.
 * `speakers` turns on the labelled layout: each message names its speaker, a reply is a bordered
 * card with the `toolsByName` tools below it (the `toolsInCard` tools inside it), and Send and Stop
 * are text buttons.
 * `composerLabel` is a visible label above the input, and the input's accessible name.
 * `showMessageTime` shows the time of each message. Off by default.
 * `modelChangeLine` draws a line above a user message whose stamped `custom.model` and
 * `custom.effort` differ from the previous operator message's pair. Off by default.
 * `startingTurn` draws a running row after the last message while a turn has no event yet. The
 * app sets it to false at the first event or when the start fails. Off by default.
 * `labels` replaces the texts of Send, Stop, Stopping and the helper line. `density` tightens the
 * spacing when `compact`. `modelPicker` draws a model and effort picker in the composer.
 * `chatTotal` draws the cost line above the messages. `emptyTemplate` replaces the empty state.
 * `itemsPanel` draws a collapsible list of the items from the newest call of a named tool, under
 * the cost line. It draws nothing until such a call gives a list, and not while restoring. Off by default.
 * `messageQueue` lets the user send while a reply runs. The messages wait above the input and send
 * as one message when the reply ends. `true` keeps the queue in memory, and an object is the app's
 * queue. Off by default. While it is on, Esc stops the run, and ↑ edits the last queued message.
 * `attachments` draws the attach button and the previews of up to 4 PNG, JPEG, GIF or WebP images
 * per message, and the app passes `createImageAttachmentAdapter()` to its runtime. Off by default.
 * Images on a sent message show whether or not this is on.
 * `copyAndHighlight` highlights the code blocks of a reply, with a header and a Copy button, and
 * draws a Copy reply button under each finished reply. Off by default. An app `SyntaxHighlighter`
 * in `markdownComponents` replaces the highlighted block.
 * `expandableTools` draws a tool call that has input or output as an expandable row, with its
 * command or args and output in a panel. Off by default, and a call with neither stays one line.
 * `groupTools` folds adjacent ordinary tool calls into one collapsed group with a count-first
 * header. The open state stays while the turn streams, and by-name tools stay outside. Off by default.
 * `integratedComposer` draws the composer as one box: the textarea on top, then one bar with attach
 * and the picker on the left and the send-key hint and Send on the right. On, Cmd+Enter and
 * Ctrl+Enter also send, and `labels.sendKey` sets the hint. Off by default.
 * `contentMeasure` caps the messages and the composer content to a centred reading width, while
 * the viewport and its scrollbar stay full width. `true` is 780px, a finite number above 0 is that
 * px, and anything else is off. Off by default.
 * `userEventRow` draws a user message as a board-style event row (dot, optional time, text, no
 * bubble or speaker) when it returns a `ChatEventTone`; `null` keeps the normal row. Off by default.
 */
export function Thread({
  restoring = false,
  emptyText = "Send a message to start.",
  placeholder = "Message…",
  UserMessageHeader,
  UserMessageFooter,
  AssistantMessageHeader,
  AssistantMessageFooter,
  composerHeader,
  input,
  remarkPlugins,
  markdownComponents,
  threadHeader,
  markdownClassName,
  queuedPosition = null,
  readOnly = false,
  disabled = false,
  onStop,
  toolsByName,
  toolsInCard,
  footer,
  speakers,
  composerLabel,
  showMessageTime = false,
  modelChangeLine = false,
  startingTurn = false,
  draftKey,
  labels,
  density = "comfortable",
  modelPicker,
  chatTotal,
  itemsPanel,
  emptyTemplate,
  messageQueue,
  attachments = false,
  copyAndHighlight = false,
  expandableTools = false,
  groupTools = false,
  integratedComposer = false,
  contentMeasure = false,
  userEventRow,
}: {
  /** While true a skeleton replaces the messages and the composer is disabled. */
  readonly restoring?: boolean;
  /** The text of the empty thread. */
  readonly emptyText?: string;
  /** The composer placeholder. */
  readonly placeholder?: string;
  /** Rendered above a user message bubble. Receives that message. */
  readonly UserMessageHeader?: ComponentType<MessageSlotProps>;
  /** Rendered below a user message bubble. Receives that message. */
  readonly UserMessageFooter?: ComponentType<MessageSlotProps>;
  /** Rendered above an assistant message, before the Thinking row and the parts. Receives that message. */
  readonly AssistantMessageHeader?: ComponentType<MessageSlotProps>;
  /** Rendered below an assistant message. Receives that message. */
  readonly AssistantMessageFooter?: ComponentType<MessageSlotProps>;
  /** Rendered inside the composer, above the input row (for example chips). */
  readonly composerHeader?: ReactNode;
  /** Replaces the default ComposerPrimitive.Input element. Send and Stop stay. */
  readonly input?: ReactNode;
  /** Remark plugins for assistant markdown. Replaces the default `[remarkGfm]`, so include remarkGfm to keep it. Pass a stable array. */
  readonly remarkPlugins?: MarkdownProps["remarkPlugins"];
  /** Markdown component overrides, merged over the default code block. Pass a stable object. */
  readonly markdownComponents?: MarkdownProps["components"];
  /** Rendered at the top of the viewport, before the empty state and the messages. Not rendered while restoring. */
  readonly threadHeader?: ReactNode;
  /** Replaces the default class of the assistant markdown root, `prose prose-sm dark:prose-invert chat-markdown max-w-none`. */
  readonly markdownClassName?: string;
  /** The run's place in the line for a free slot, while it waits. Null when it does not wait. */
  readonly queuedPosition?: number | null;
  /** When true the composer is not rendered. */
  readonly readOnly?: boolean;
  /** When true the composer is disabled. */
  readonly disabled?: boolean;
  /**
   * Called when Stop is pressed during a run, before the run is cancelled. A returned Promise
   * keeps a disabled "Stopping…" button in place of Send and Stop until it settles. A rejection
   * shows its reason in the composer. The Promise must settle, for example through a fetch timeout.
   */
  readonly onStop?: () => void | Promise<unknown>;
  /** Components for tool calls, keyed by tool name. Absent, every tool call uses the default line. */
  readonly toolsByName?: ToolsByName;
  /**
   * The names of `toolsByName` tools that draw inside the reply card, at their part position, instead
   * of below it. It takes effect with `speakers`. The plain layout already draws them inside the message.
   * Off by default.
   */
  readonly toolsInCard?: readonly string[];
  /** Rendered after the messages, inside the scroll area. Not rendered while restoring. */
  readonly footer?: ReactNode;
  /** Turns on the labelled layout, with the names the user and the assistant show as. */
  readonly speakers?: ThreadSpeakers;
  /** The visible composer label, and the input's accessible name. */
  readonly composerLabel?: string;
  /** Shows the time of each message. Off by default. */
  readonly showMessageTime?: boolean;
  /**
   * Draws a line above a user message whose `metadata.custom.model` and `metadata.custom.effort`
   * differ from the previous operator message's pair. Off by default. See the README.
   */
  readonly modelChangeLine?: boolean;
  /** Draws a running row while a turn has no event yet. The app sets it to false at the first event or on a failed start. Off by default. */
  readonly startingTurn?: boolean;
  /**
   * The chat key of the unsent draft. A string is the key, and null turns drafts off. Unset, the
   * key is the page path and query. An app with more than one chat per URL passes its own key.
   */
  readonly draftKey?: string | null;
  /** The texts of Send, Stop, Stopping and the helper line. Each one given replaces its default. */
  readonly labels?: Partial<ThreadLabels>;
  /** `comfortable` (default) or `compact`, which tightens the viewport and the composer spacing. */
  readonly density?: ThreadDensity;
  /** A model and effort picker in the composer. Off by default. Disabled while restoring or disabled. */
  readonly modelPicker?: ChatModelPicker;
  /** The cost line above the messages: the model and the cost so far. Off by default. */
  readonly chatTotal?: ChatTotal;
  /** The items panel: the list of the newest call of a named tool. Off by default. Not rendered while restoring. */
  readonly itemsPanel?: ToolItemsPanelConfig;
  /** Replaces the empty state's icon and text, until the first message. Empty or unset keeps the default. */
  readonly emptyTemplate?: string;
  /**
   * Lets the user queue messages while a reply runs. `true` keeps the queue in memory. An object
   * is the app's queue, and its items are drawn as given. Unset or `false` keeps the composer as it is.
   */
  readonly messageQueue?: boolean | ChatMessageQueue;
  /** Draws the attach control and the previews of image attachments. Off by default. */
  readonly attachments?: boolean;
  /** Highlights code blocks and draws their Copy buttons, and a Copy reply button under each finished reply. Off by default. */
  readonly copyAndHighlight?: boolean;
  /**
   * Draws a tool call with input or output as an expandable row: a summary with a preview and the
   * status, and a panel with the command or args and the output, each with a Copy button. Off by
   * default. Off, or for a call with no input or output, the tool line is today's.
   */
  readonly expandableTools?: boolean;
  /**
   * Folds adjacent ordinary tool calls into one collapsed group card, with a count-first header.
   * The user's open state stays while the turn streams, and by-name tools stay outside. Off by default.
   */
  readonly groupTools?: boolean;
  /**
   * Draws the composer as one box: the textarea on top, and one bar below with attach and the
   * picker on the left and the send-key hint and Send on the right. On, Cmd+Enter and Ctrl+Enter
   * also send. Off by default, and today's layout and keys stay.
   */
  readonly integratedComposer?: boolean;
  /**
   * Caps the messages and the composer content to a centred reading width, while the viewport and
   * its scrollbar stay full width. `true` caps at 780px, a finite number above 0 caps at that px,
   * and anything else is off. The board range is 780 to 960. Off by default.
   */
  readonly contentMeasure?: boolean | number;
  /** Draws a user message as a board-style event row when it returns a tone; `null` keeps the normal row. Off by default. */
  readonly userEventRow?: (message: ThreadMessage) => ChatEventTone | null;
}) {
  const text = withLabels(DEFAULT_THREAD_LABELS, labels);
  const compactLabels = useMemo(
    () => ({ compactAuto: text.compactAuto, compactManual: text.compactManual, compactIdle: text.compactIdle }),
    [text.compactAuto, text.compactManual, text.compactIdle],
  );
  const memoryQueue = useMemoryMessageQueue();
  const queue: ChatMessageQueue | undefined =
    typeof messageQueue === "object" ? messageQueue : messageQueue === true ? memoryQueue : undefined;
  const queueOn = queue !== undefined;
  const queueItems = queue?.items ?? [];
  const compact = density === "compact";
  // The reading width, or null when off. `true` is the board's 780px, a finite number above 0 is
  // itself, and anything else is off.
  const contentMeasurePx: number | null =
    contentMeasure === true
      ? DEFAULT_CONTENT_MEASURE_PX
      : typeof contentMeasure === "number" && Number.isFinite(contentMeasure) && contentMeasure > 0
        ? contentMeasure
        : null;
  const contentMeasureOn = contentMeasurePx !== null;
  const contentMeasureStyle = contentMeasurePx === null ? undefined : { maxWidth: contentMeasurePx };
  const slots = useMemo(
    () => ({
      UserMessageHeader,
      UserMessageFooter,
      AssistantMessageHeader,
      AssistantMessageFooter,
      remarkPlugins,
      markdownComponents,
      markdownClassName,
      copyAndHighlight,
      expandableTools,
      groupTools,
    }),
    [
      UserMessageHeader,
      UserMessageFooter,
      AssistantMessageHeader,
      AssistantMessageFooter,
      remarkPlugins,
      markdownComponents,
      markdownClassName,
      copyAndHighlight,
      expandableTools,
      groupTools,
    ],
  );
  const inputId = useId();
  const hintId = useId();
  const enterHandlerRef = useRef<ComposerEnterHandler | null>(null);
  const submitRef = useRef<(() => void) | null>(null);
  const composerInput = useMemo(
    () => ({ hintId, enterHandlerRef, submitRef }),
    [hintId, enterHandlerRef, submitRef],
  );
  const labelled = speakers !== undefined;
  const aui = useAui();
  const running = useAuiState((state) => state.thread.isRunning);
  const stop = usePendingAction(() => onStop?.());
  const formRef = useRef<HTMLFormElement>(null);
  // Set when Stop or Esc ends the run, so that run end does not send the queue.
  const flushRef = useRef<QueueFlushHandle | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  // The attachment reason for the composer alert line. Cleared by the next add or send.
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const composerError = stop.error ?? queueError ?? attachmentError;
  const attachmentCount = useAuiState((state) => state.composer.attachments.length);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Images need text to send.
  const sendNeedsText = () =>
    aui.composer.getState().attachments.length > 0 && aui.composer.getState().text.trim() === "";
  // The time the run last flipped, so Send and Stop clicks right after a flip can be ignored.
  const lastFlip = useRef({ running, at: Number.NEGATIVE_INFINITY });
  useEffect(() => {
    if (lastFlip.current.running !== running) lastFlip.current = { running, at: Date.now() };
  }, [running]);
  // Only event handlers call it. The compiler cannot see that through the queue's stop path.
  // eslint-disable-next-line react-hooks/purity
  const withinGuard = () => Date.now() - lastFlip.current.at < GUARD_MS;
  const onSendClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (withinGuard()) {
      event.preventDefault();
      return;
    }
    if (sendNeedsText()) {
      event.preventDefault();
      setAttachmentError(text.attachmentNeedsText);
      return;
    }
    setAttachmentError(null);
    stop.clear();
  };
  // Runs a queue callback. A rejection shows its reason in the composer alert.
  const runQueueAction = async (action: () => void | Promise<unknown>) => {
    setQueueError(null);
    try {
      await action();
    } catch (cause) {
      setQueueError(failureReason(cause));
    }
  };
  // Puts the queued texts back in the composer, before the typed text, and empties the queue.
  // Then the caller runs the stop.
  const returnQueueToComposer = () => {
    if (queue === undefined) return;
    flushRef.current?.markStopped();
    const texts = queue.items.map((item) => item.text);
    if (texts.length === 0) return;
    aui.composer.setText(mergeIntoComposer(texts, aui.composer.getState().text));
    focusComposer();
    void runQueueAction(() => queue.onFlush());
  };
  const focusComposer = () => {
    formRef.current?.querySelector<HTMLElement>("textarea, input")?.focus();
  };
  // Adds the composer text to the queue. Empty text does nothing. A rejected add puts it back.
  const queueComposerText = async () => {
    if (queue === undefined) return;
    // Images do not enter the queue. The text and the images stay in the composer.
    if (aui.composer.getState().attachments.length > 0) {
      setAttachmentError(text.attachmentQueue);
      return;
    }
    const value = aui.composer.getState().text.trim();
    if (value === "") return;
    setQueueError(null);
    aui.composer.setText("");
    try {
      await queue.onAdd(value);
    } catch (cause) {
      aui.composer.setText(mergeIntoComposer([value], aui.composer.getState().text));
      setQueueError(failureReason(cause));
    }
  };
  // The reason a picked file is refused before it is added, or null when it may be added.
  const attachmentProblem = (file: File): string | null => {
    const rejection = imageRejection(file);
    if (rejection === "type") return text.attachmentType;
    if (rejection === "size") return text.attachmentSize;
    return null;
  };
  // Adds the picked files in order, up to the limit. The first reason a file is refused is shown.
  const addImages = async (files: File[]) => {
    let reason: string | null = null;
    // Counted here, not read back from the composer, so each file sees the ones added before it.
    let count = aui.composer.getState().attachments.length;
    for (const file of files) {
      const problem = count >= MAX_ATTACHMENTS ? text.attachmentCount : attachmentProblem(file);
      if (problem !== null) {
        reason ??= problem;
        continue;
      }
      try {
        await aui.composer.addAttachment(file);
        count += 1;
      } catch (cause) {
        reason ??= failureReason(cause);
        break;
      }
    }
    setAttachmentError(reason);
  };
  const onFilesPicked = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // Clear the input, so picking the same file again still fires a change.
    event.target.value = "";
    void addImages(files);
  };
  const editQueuedItem = (item: ChatQueuedMessage) => {
    if (queue === undefined) return;
    aui.composer.setText(mergeIntoComposer([item.text], aui.composer.getState().text));
    focusComposer();
    void runQueueAction(() => queue.onEdit(item.id));
  };
  const removeQueuedItem = (item: ChatQueuedMessage) => {
    if (queue === undefined) return;
    void runQueueAction(() => queue.onRemove(item.id));
  };
  const onQueueClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (withinGuard()) {
      event.preventDefault();
      return;
    }
    void queueComposerText();
  };
  // The runtime cancel runs after this handler, unless it prevents the default.
  const onStopClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (withinGuard()) {
      event.preventDefault();
      return;
    }
    returnQueueToComposer();
    void stop.run();
  };
  const resolvedDraftKey = useMemo(() => {
    if (draftKey !== undefined) return draftKey;
    return typeof window === "undefined" ? null : defaultDraftKey(window.location);
  }, [draftKey]);
  useEffect(() => {
    pruneDrafts();
  }, []);
  // Enter adds a line. Shift+Enter sends. This capture handler stops every composer Enter before
  // the input's own handler, so the input never submits by itself. An app input registers an
  // onEnter through useThreadComposerInput; it runs first, and preventDefault() stops the rest.
  // With messageQueue on, the send key queues while a run is active, and Esc and ↑ act on the queue.
  // `submit()` from useThreadComposerInput runs the same path.
  // The send key. Idle, it sends. While a run holds the queue on, it queues. A pending stop blocks it.
  const submitComposer = () => {
    if (stop.pending) return;
    if (running) {
      if (queue !== undefined) void queueComposerText();
      return;
    }
    if (sendNeedsText()) {
      setAttachmentError(text.attachmentNeedsText);
      return;
    }
    if (aui.composer.getState().canSend) {
      setAttachmentError(null);
      aui.composer.send();
    }
  };
  useLayoutEffect(() => {
    submitRef.current = submitComposer;
  });
  const onComposerKeyDownCapture = (event: ReactKeyboardEvent<HTMLElement>) => {
    // Keys from the model switch dialog belong to the dialog, not the composer (design D10).
    if ((event.target as Element).closest?.(".chat-model-switch")) return;
    if (queue !== undefined && event.key === "Escape" && running) {
      if (event.nativeEvent.isComposing) return;
      // Esc takes the Stop path, so assistant-ui's own cancelOnEscape does not cancel a second time.
      event.preventDefault();
      event.stopPropagation();
      returnQueueToComposer();
      void stop.run();
      aui.thread.cancelRun();
      return;
    }
    if (queue !== undefined && event.key === "ArrowUp") {
      const last = queueItems[queueItems.length - 1];
      const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
      const target = event.target as HTMLElement;
      const inInput = target.tagName === "TEXTAREA" || target.tagName === "INPUT";
      if (
        plain &&
        inInput &&
        !event.nativeEvent.isComposing &&
        last !== undefined &&
        aui.composer.getState().text === ""
      ) {
        event.preventDefault();
        editQueuedItem(last);
      }
      return;
    }
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    enterHandlerRef.current?.(event);
    if (event.defaultPrevented) return;
    // With integratedComposer on, Cmd+Enter and Ctrl+Enter also send, as the board does.
    const modEnter =
      integratedComposer && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey;
    const shiftEnter = event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!shiftEnter && !modEnter) return;
    event.preventDefault();
    submitComposer();
  };
  const sideItems = itemsPanel?.placement === "side" ? itemsPanel : undefined;
  // The composer parts above the layout: the header slot, the queue, the previews and the label.
  // Both the default row layout and the integrated layout draw them the same way.
  const composerAboveBox = (
    <>
      {composerHeader}
      {queuedPosition !== null ? <QueuedStatus position={queuedPosition} /> : null}
      {composerError === null ? null : (
        <p role="alert" className="chat-action-error text-xs text-destructive">
          {composerError}
        </p>
      )}
      {queueItems.length === 0 ? null : (
        <div
          role="group"
          aria-label="Queued messages"
          className="chat-queue flex flex-col gap-1.5"
        >
          <p className="chat-queue-note text-xs text-muted-foreground">
            {queueItems.length === 1 ? text.queuedOne : text.queuedMany}
          </p>
          {queueItems.map((item) => (
            <div
              key={item.id}
              className="chat-queue-item flex items-center gap-2.5 rounded-md border border-dashed bg-muted/50 px-2.5 py-2 text-sm"
            >
              <span className="chat-queue-tag shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--warning,var(--primary))]">
                {text.queuedTag}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {item.text}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-[26px] shrink-0"
                onClick={() => editQueuedItem(item)}
              >
                {text.edit}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-[26px] shrink-0"
                aria-label="Remove queued message"
                onClick={() => removeQueuedItem(item)}
              >
                {text.remove}
              </Button>
            </div>
          ))}
        </div>
      )}
      {attachments && attachmentCount > 0 ? (
        <div
          role="group"
          aria-label="Attached images"
          className="chat-attachments flex flex-wrap gap-2"
        >
          <RemoveAttachmentLabelContext.Provider value={text.removeAttachment}>
            <ComposerPrimitive.Attachments components={COMPOSER_ATTACHMENT_COMPONENTS} />
          </RemoveAttachmentLabelContext.Provider>
        </div>
      ) : null}
      {composerLabel === undefined ? null : (
        <label
          htmlFor={input === undefined ? inputId : undefined}
          className="text-xs text-muted-foreground"
        >
          {composerLabel}
        </label>
      )}
    </>
  );
  // The row composer's content. With the measure on it sits in a centred column of the measure
  // width; without it these are the composer root's children, as before.
  const composerRowBody = (
    <>
      {composerAboveBox}
      <div className="flex items-end gap-2">
        {attachments ? (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={IMAGE_ATTACHMENT_ACCEPT}
              className="hidden"
              onChange={onFilesPicked}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="chat-attach shrink-0"
              aria-label={text.attach}
              disabled={attachmentCount >= MAX_ATTACHMENTS}
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip aria-hidden />
            </Button>
          </>
        ) : null}
        {input ?? (
          <ComposerPrimitive.Input
            id={composerLabel === undefined ? undefined : inputId}
            className="chat-input max-h-40 min-h-9 flex-1 resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            placeholder={queueOn && running ? text.queuePlaceholder : placeholder}
            aria-label={composerLabel ?? "Message"}
            aria-describedby={hintId}
            rows={labelled ? 2 : 1}
            addAttachmentOnPaste={false}
          />
        )}
        {stop.pending ? (
          labelled ? (
            <Button className="h-11 shrink-0 px-4" disabled aria-busy="true" data-pending="">
              <PendingSpinner />
              {text.stopping}
            </Button>
          ) : (
            <Button
              size="icon"
              variant="secondary"
              className="shrink-0 rounded-full"
              disabled
              aria-busy="true"
              aria-label={text.stopping}
              data-pending=""
            >
              <LoaderCircle className="motion-safe:animate-spin" aria-hidden />
            </Button>
          )
        ) : (
          <>
            <ThreadPrimitive.If running={false}>
              <ComposerPrimitive.Send asChild onClick={onSendClick}>
                {labelled ? (
                  <Button className="h-11 shrink-0 px-4">{text.send}</Button>
                ) : (
                  <Button
                    size="icon"
                    className="shrink-0 rounded-full"
                    aria-label={text.send}
                  >
                    <ArrowUp />
                  </Button>
                )}
              </ComposerPrimitive.Send>
            </ThreadPrimitive.If>
            <ThreadPrimitive.If running>
              <ComposerPrimitive.Cancel asChild onClick={onStopClick}>
                {labelled ? (
                  <Button
                    variant="outline"
                    className="h-11 shrink-0 border-destructive bg-transparent px-4 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    {text.stop}
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    variant="secondary"
                    className="shrink-0 rounded-full"
                    aria-label={text.stop}
                  >
                    <Square className="fill-current" />
                  </Button>
                )}
              </ComposerPrimitive.Cancel>
              {queueOn ? (
                labelled ? (
                  <Button
                    type="button"
                    className="h-11 shrink-0 px-4"
                    onClick={onQueueClick}
                  >
                    {text.queue}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="icon"
                    className="shrink-0 rounded-full"
                    aria-label={text.queue}
                    onClick={onQueueClick}
                  >
                    <ArrowUp />
                  </Button>
                )
              ) : null}
            </ThreadPrimitive.If>
          </>
        )}
      </div>
      {modelPicker === undefined ? null : modelPicker.mode === "dialog" ? (
        <ModelSwitch picker={modelPicker} />
      ) : (
        <ModelPicker picker={modelPicker} />
      )}
      <p id={hintId} className="chat-composer-hint text-xs text-muted-foreground">
        {queueOn && running ? text.queueHint : text.keyboardHint}
      </p>
    </>
  );
  // The viewport's content. With the measure on it sits in one centred column, inside the
  // full-width scroller, so the scrollbar stays at the pane's right edge.
  const viewportContent = restoring ? (
    <ChatSkeleton />
  ) : (
    <>
      {threadHeader}
      {startingTurn ? null : (
        <ThreadPrimitive.Empty>
          {emptyTemplate ? (
            <div className="chat-empty-template whitespace-pre-wrap rounded-md border border-dashed px-4 py-3 text-sm text-muted-foreground">
              {emptyTemplate}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
              <MessageSquare className="size-5 text-muted-foreground" />
              <p className="chat-empty text-sm text-muted-foreground">{emptyText}</p>
            </div>
          )}
        </ThreadPrimitive.Empty>
      )}
      <ThreadPrimitive.Messages components={{ UserMessage, AssistantMessage }} />
      {startingTurn ? <StartingTurnRow /> : null}
      {footer}
    </>
  );
  const threadBody = (
    <>
      {chatTotal === undefined ? null : (
        <p
          className="chat-total border-b px-4 py-1.5 text-xs text-muted-foreground"
          title="Total cost of this chat so far"
        >
          {formatChatTotal(chatTotal)}
        </p>
      )}
      {itemsPanel === undefined || restoring || sideItems !== undefined ? null : (
        <ToolItemsPanel config={itemsPanel} />
      )}
      <ThreadPrimitive.Viewport
        turnAnchor="bottom"
        autoScroll
        scrollToBottomOnInitialize
        scrollToBottomOnRunStart
        className={`chat-viewport flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain ${compact ? "gap-2 p-2" : "gap-4 p-4"}`}
      >
        {contentMeasureOn ? (
          <div
            className={`chat-thread-inner mx-auto flex w-full min-w-0 flex-1 flex-col ${compact ? "gap-2" : "gap-4"}`}
            style={contentMeasureStyle}
          >
            {viewportContent}
          </div>
        ) : (
          viewportContent
        )}
      </ThreadPrimitive.Viewport>
      {readOnly || resolvedDraftKey === null ? null : (
        <ComposerDraft draftKey={resolvedDraftKey} />
      )}
      {queue === undefined ? null : (
        <QueueFlush ref={flushRef} queue={queue} onError={setQueueError} />
      )}
      {/* A disabled fieldset disables the native input and the send button inside it. */}
      {readOnly ? null : (
        <fieldset disabled={restoring || disabled} className="contents">
          <ComposerPrimitive.Root
            ref={formRef}
            className={
              integratedComposer
                ? "chat-composer relative flex min-w-0 flex-col border-t bg-background px-6 pb-3.5 pt-2.5 max-lg:px-4 max-lg:pb-3 max-lg:pt-2 max-sm:px-2.5 max-sm:pb-2.5 max-sm:pt-2"
                : contentMeasureOn
                  ? `chat-composer relative flex flex-col border-t ${compact ? "p-2" : "p-3"}`
                  : `chat-composer relative flex flex-col border-t ${compact ? "gap-1.5 p-2" : "gap-2 p-3"}`
            }
            onKeyDownCapture={onComposerKeyDownCapture}
          >
            <ComposerInputContext.Provider value={composerInput}>
              {integratedComposer ? (
                <div
                  className={`chat-composer-column mx-auto flex w-full min-w-0 flex-col gap-2${contentMeasureOn ? "" : " max-w-[780px]"}`}
                  style={contentMeasureStyle}
                >
                  {composerAboveBox}
                  <div className="chat-composer-box min-w-0 overflow-hidden rounded-lg border bg-card focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15">
                    {input ?? (
                      <ComposerPrimitive.Input
                        id={composerLabel === undefined ? undefined : inputId}
                        className="chat-input block max-h-[140px] min-h-[54px] w-full resize-none border-0 bg-transparent px-[13px] pb-1.5 pt-2.5 text-[13px] leading-[1.45] shadow-none outline-none placeholder:text-muted-foreground/70"
                        placeholder={queueOn && running ? text.queuePlaceholder : placeholder}
                        aria-label={composerLabel ?? "Message"}
                        aria-describedby={hintId}
                        rows={2}
                        addAttachmentOnPaste={false}
                      />
                    )}
                    <div className="chat-composer-bar flex h-9 min-w-0 items-center justify-between gap-2 border-t border-border/55 bg-foreground/[0.015] px-2">
                      <div className="chat-composer-tools flex min-w-0 flex-1 items-center gap-1">
                        {attachments ? (
                          <>
                            <input
                              ref={fileInputRef}
                              type="file"
                              multiple
                              accept={IMAGE_ATTACHMENT_ACCEPT}
                              className="hidden"
                              onChange={onFilesPicked}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="chat-attach size-[26px] shrink-0 rounded-md text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
                              aria-label={text.attach}
                              disabled={attachmentCount >= MAX_ATTACHMENTS}
                              onClick={() => fileInputRef.current?.click()}
                            >
                              <Paperclip aria-hidden />
                            </Button>
                          </>
                        ) : null}
                        {modelPicker === undefined ? null : modelPicker.mode === "dialog" ? (
                          <ModelSwitch picker={modelPicker} inBar />
                        ) : (
                          <ModelPicker picker={modelPicker} inBar />
                        )}
                      </div>
                      <div className="chat-composer-send flex shrink-0 items-center gap-2">
                        <kbd
                          className="chat-send-key rounded-sm border bg-foreground/[0.04] px-[5px] py-0.5 font-mono text-[10px] leading-none text-muted-foreground max-sm:hidden"
                          aria-hidden
                        >
                          {text.sendKey}
                        </kbd>
                        {stop.pending ? (
                          <Button
                            className="h-[26px] shrink-0 rounded-md px-[11px] text-xs font-semibold"
                            disabled
                            aria-busy="true"
                            data-pending=""
                          >
                            <PendingSpinner />
                            {text.stopping}
                          </Button>
                        ) : (
                          <>
                            <ThreadPrimitive.If running={false}>
                              <ComposerPrimitive.Send asChild onClick={onSendClick}>
                                <Button className="h-[26px] shrink-0 gap-[5px] rounded-md px-[11px] text-xs font-semibold has-[>svg]:px-[11px]">
                                  {text.send}
                                  <SendIcon className="size-3.5" aria-hidden />
                                </Button>
                              </ComposerPrimitive.Send>
                            </ThreadPrimitive.If>
                            <ThreadPrimitive.If running>
                              <ComposerPrimitive.Cancel asChild onClick={onStopClick}>
                                <Button
                                  variant="outline"
                                  className="h-[26px] shrink-0 rounded-md border-destructive bg-transparent px-[11px] text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                                >
                                  {text.stop}
                                </Button>
                              </ComposerPrimitive.Cancel>
                              {queueOn ? (
                                <Button
                                  type="button"
                                  className="h-[26px] shrink-0 rounded-md px-[11px] text-xs font-semibold"
                                  onClick={onQueueClick}
                                >
                                  {text.queue}
                                </Button>
                              ) : null}
                            </ThreadPrimitive.If>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <p id={hintId} className="chat-composer-hint sr-only">
                    {queueOn && running ? text.queueHint : text.keyboardHint}
                  </p>
                </div>
              ) : contentMeasureOn ? (
                <div
                  className={`chat-composer-column mx-auto flex w-full min-w-0 flex-col ${compact ? "gap-1.5" : "gap-2"}`}
                  style={contentMeasureStyle}
                >
                  {composerRowBody}
                </div>
              ) : (
                composerRowBody
              )}
            </ComposerInputContext.Provider>
          </ComposerPrimitive.Root>
        </fieldset>
      )}
    </>
  );

  // Keyed on the names, so an inline array from the app keeps the same set between renders.
  const toolsInCardKey = toolsInCard?.join("\u0000");
  const toolsInCardSet = useMemo(
    () => (toolsInCardKey === undefined ? undefined : new Set(toolsInCardKey.split("\u0000"))),
    [toolsInCardKey],
  );
  return (
    <ThreadSlotsContext.Provider value={slots}>
      <SpeakersContext.Provider value={speakers}>
        <UserEventRowContext.Provider value={userEventRow}>
          <ToolsInCardContext.Provider value={toolsInCardSet}>
        <ToolsByNameContext.Provider value={toolsByName}>
          <ShowTimeContext.Provider value={showMessageTime}>
            <ModelChangeLineContext.Provider value={modelChangeLine}>
              <CodeLabelsScope on={copyAndHighlight} labels={text}>
                <ToolRowLabelsScope on={expandableTools} labels={text}>
                <CompactLabelsContext.Provider value={compactLabels}>
                  <ThreadPrimitive.Root
                    className={`chat-thread flex h-full max-h-dvh min-h-0 min-w-0 flex-1 ${sideItems === undefined ? "flex-col" : "flex-row"}`}
                    data-density={density}
                  >
                    {sideItems === undefined ? threadBody : (
                      <div className="chat-thread-main flex min-h-0 min-w-0 flex-1 flex-col">
                        {threadBody}
                      </div>
                    )}
                    {sideItems === undefined || restoring ? null : <ToolItemsPanel config={sideItems} />}
                  </ThreadPrimitive.Root>
                </CompactLabelsContext.Provider>
                </ToolRowLabelsScope>
              </CodeLabelsScope>
            </ModelChangeLineContext.Provider>
          </ShowTimeContext.Provider>
        </ToolsByNameContext.Provider>
          </ToolsInCardContext.Provider>
        </UserEventRowContext.Provider>
      </SpeakersContext.Provider>
    </ThreadSlotsContext.Provider>
  );
}
