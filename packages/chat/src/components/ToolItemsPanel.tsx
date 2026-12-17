"use client";

import { useEffect, useMemo, useId, useRef, useState, type ReactNode } from "react";
import { useAuiState } from "@assistant-ui/react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleMinus,
  type LucideIcon,
} from "lucide-react";

/** One row of the items panel: a title, a status and an optional one-line note. */
export interface ToolItem {
  readonly title: string;
  readonly status: string;
  readonly note?: string;
}

/** Where the panel sits: `top` is the strip above the messages, `side` a column on the right. */
export type ToolItemsPanelPlacement = "top" | "side";

/** The panel's config, from the `itemsPanel` prop of Thread. */
export interface ToolItemsPanelConfig {
  /** The tool whose newest call feeds the panel, for example "TodoWrite". */
  readonly toolName: string;
  /** The panel title. */
  readonly title: string;
  /** Display label per status. A status with no entry shows as sent. */
  readonly statusLabels?: Readonly<Record<string, string>>;
  /** Maps the call's input to items. Default `parseToolItems`. Null means the call has no list. */
  readonly toItems?: (input: unknown) => readonly ToolItem[] | null;
  /** `top` (default): a strip above the messages. `side`: a column on the right of the thread. */
  readonly placement?: ToolItemsPanelPlacement;
  /** Side placement: the icon per status, drawn at the start of each row. */
  readonly statusIcons?: Readonly<Record<string, ReactNode>>;
  /** Side placement: statuses whose titles show struck through and muted. */
  readonly struckStatuses?: readonly string[];
  /** Side placement only: a Before Apply checklist above the topics. Off when unset. */
  readonly checklist?: ToolChecklistConfig;
}

/** A checklist item's mark: ticked (with its quote), not applicable, unmarked, or refused. */
export type ToolChecklistMark = "ticked" | "na" | "unmarked" | "refused";

/** One checklist item. It blocks when refused, or when unmarked with `blocks` set. */
export interface ToolChecklistItem {
  /** Short id drawn before the title, for example "C1". Also the React key. */
  readonly id: string;
  readonly title: string;
  readonly mark: ToolChecklistMark;
  /** ticked: the quote. na: the reason. refused: why the tick was refused. unmarked: an optional note. */
  readonly note?: string;
  /** ticked: who and when, for example "you, 14:02". */
  readonly source?: string;
  /** unmarked only: the item blocks. A refused item always blocks. */
  readonly blocks?: boolean;
}

/** Every label the checklist draws. The app passes all of them; the package has no defaults. */
export interface ToolChecklistLabels {
  /** Section heading, for example "Before Apply". */
  readonly title: string;
  /** Heading drawn over the topics when a checklist shows, for example "Topics". */
  readonly topics: string;
  /** Icon names: "Ticked", "Not applicable", "Not marked". */
  readonly ticked: string;
  readonly notApplicable: string;
  readonly unmarked: string;
  /** Note prefix for an N/A item, for example "N/A". */
  readonly naPrefix: string;
  /** Icon name and note prefix of a blocking item, for example "Blocks the shape". */
  readonly blocks: string;
  /** Note text of a refused item, for example "tick refused". */
  readonly refused: string;
  /** Header status: "0 of 7 marked". */
  readonly progress: (marked: number, total: number) => string;
  /** Header status: "2 block the shape". */
  readonly blocked: (count: number) => string;
  /** Header status when every item is ticked or N/A: "Ready to propose". */
  readonly ready: string;
}

/** The checklist of the side panel: its items and its labels. */
export interface ToolChecklistConfig {
  readonly items: readonly ToolChecklistItem[];
  readonly labels: ToolChecklistLabels;
}

/** The checklist header's status: the text and the tone it draws in. */
export interface ToolChecklistStatus {
  readonly text: string;
  readonly tone: "muted" | "success" | "warning";
}

/** The part of a thread message the panel reads: a tool call carries `toolName` and `args`. */
export interface PartLike {
  readonly type: string;
  readonly toolName?: string;
  readonly args?: unknown;
}

/** The part of a thread message the panel reads. Any thread message fits it. */
export interface MessageLike {
  readonly content: readonly PartLike[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The default mapping: `{ items: [{ title, status, note? }] }`. An input with no `items` array
 * gives null. An entry without a string title and status is dropped, and a note that is not a
 * string is dropped with it.
 */
export function parseToolItems(input: unknown): ToolItem[] | null {
  if (!isRecord(input) || !Array.isArray(input.items)) return null;
  const items: ToolItem[] = [];
  for (const entry of input.items) {
    if (!isRecord(entry)) continue;
    if (typeof entry.title !== "string" || typeof entry.status !== "string") continue;
    items.push(
      typeof entry.note === "string"
        ? { title: entry.title, status: entry.status, note: entry.note }
        : { title: entry.title, status: entry.status },
    );
  }
  return items;
}

/**
 * Claude Code's TodoWrite input `{ todos: [{ content, status, activeForm }] }`. The content is the
 * title, and activeForm is the note only while the todo is in_progress.
 */
export function todoWriteItems(input: unknown): ToolItem[] | null {
  if (!isRecord(input) || !Array.isArray(input.todos)) return null;
  const items: ToolItem[] = [];
  for (const todo of input.todos) {
    if (!isRecord(todo)) continue;
    if (typeof todo.content !== "string" || typeof todo.status !== "string") continue;
    const note =
      todo.status === "in_progress" && typeof todo.activeForm === "string"
        ? todo.activeForm
        : undefined;
    items.push(
      note === undefined
        ? { title: todo.content, status: todo.status }
        : { title: todo.content, status: todo.status, note },
    );
  }
  return items;
}

/**
 * The items of the newest call of `toolName` whose mapping gives a list. Messages and parts are
 * read newest first. A call with no `args.input`, or one that maps to null, is skipped, so an
 * older list stays shown. Null when no call gives a list.
 */
export function latestToolItems(
  messages: readonly MessageLike[],
  toolName: string,
  toItems: (input: unknown) => readonly ToolItem[] | null,
): readonly ToolItem[] | null {
  for (let m = messages.length - 1; m >= 0; m--) {
    const parts = messages[m]?.content ?? [];
    for (let p = parts.length - 1; p >= 0; p--) {
      const part = parts[p];
      if (part?.type !== "tool-call" || part.toolName !== toolName) continue;
      const input = isRecord(part.args) ? part.args.input : undefined;
      if (input === undefined) continue;
      const items = toItems(input);
      if (items !== null) return items;
    }
  }
  return null;
}

/**
 * The side panel's summary: the count per status, as "3 in scope · 1 open". Statuses come in the
 * key order of `statusLabels`, then unknown statuses in first-seen order. Zero counts are left
 * out, and each label is lowercased.
 */
export function toolItemsSummary(
  items: readonly ToolItem[],
  statusLabels?: Readonly<Record<string, string>>,
): string {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
  const order = [...Object.keys(statusLabels ?? {}), ...counts.keys()].filter(
    (status, index, all) => all.indexOf(status) === index && counts.has(status),
  );
  return order
    .map((status) => `${counts.get(status)} ${(statusLabels?.[status] ?? status).toLowerCase()}`)
    .join(" · ");
}

/** Whether a checklist item blocks: refused always does, unmarked does when `blocks` is set. */
function checklistBlocks(item: ToolChecklistItem): boolean {
  return item.mark === "refused" || (item.mark === "unmarked" && item.blocks === true);
}

/**
 * The checklist header's status. Blocking items win and read as the count. Then, with at least one
 * item and every item ticked or N/A, it reads ready. Otherwise it counts the ticked and N/A items.
 */
export function checklistStatus(
  items: readonly ToolChecklistItem[],
  labels: ToolChecklistLabels,
): ToolChecklistStatus {
  const blocking = items.filter(checklistBlocks).length;
  if (blocking > 0) return { text: labels.blocked(blocking), tone: "warning" };
  const marked = items.filter((item) => item.mark === "ticked" || item.mark === "na").length;
  if (items.length > 0 && marked === items.length) return { text: labels.ready, tone: "success" };
  return { text: labels.progress(marked, items.length), tone: "muted" };
}

/**
 * A collapsible list of the items from the newest call of the configured tool. It draws nothing
 * until a call gives a list. It reads the thread from the runtime, so it updates while the reply
 * streams and after a transcript is imported. With `placement: "side"` it draws the side column.
 */
export function ToolItemsPanel({ config }: { readonly config: ToolItemsPanelConfig }) {
  const messages = useAuiState((state) => state.thread.messages);
  const toItems = config.toItems ?? parseToolItems;
  const items = useMemo(
    () => latestToolItems(messages, config.toolName, toItems),
    [messages, config.toolName, toItems],
  );
  const [open, setOpen] = useState(true);
  const listId = useId();
  if (config.placement === "side") {
    // A checklist draws the side column even before any call gives a list (design D5).
    if (items === null && config.checklist === undefined) return null;
    return (
      <SideItemsPanel
        config={config}
        items={items}
        open={open}
        onToggle={() => setOpen((value) => !value)}
      />
    );
  }
  if (items === null) return null;
  return (
    <section className="chat-items-panel border-b text-xs">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 px-4 py-1.5 text-left text-muted-foreground"
      >
        <span className="font-medium">{config.title}</span>
        <span>{items.length}</span>
      </button>
      {open ? (
        <ul id={listId} className="max-h-48 overflow-y-auto border-t px-4 py-1.5">
          {items.map((item, index) => (
            <li key={index} data-status={item.status} className="flex min-w-0 flex-col py-0.5">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 text-muted-foreground">
                  {config.statusLabels?.[item.status] ?? item.status}
                </span>
                <span className="min-w-0 truncate">{item.title}</span>
              </span>
              {item.note === undefined ? null : (
                <span className="truncate text-muted-foreground">{item.note}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

const TONE_CLASS: Record<ToolChecklistStatus["tone"], string> = {
  muted: "text-muted-foreground",
  success: "text-[color:var(--success,var(--primary))]",
  warning: "text-[color:var(--warning,var(--primary))]",
};

/** What a checklist row draws: its icon, icon name and tone, and its note line and tone. */
interface ChecklistRowView {
  readonly Icon: LucideIcon;
  readonly label: string;
  readonly iconTone: ToolChecklistStatus["tone"];
  readonly note?: string;
  readonly noteTone: ToolChecklistStatus["tone"];
  readonly blocks: boolean;
}

/** The icon and note of one checklist item, with the note rules of design D2. */
function checklistRowView(item: ToolChecklistItem, labels: ToolChecklistLabels): ChecklistRowView {
  const blocks = checklistBlocks(item);
  if (item.mark === "ticked") {
    const note =
      item.note === undefined
        ? undefined
        : `“${item.note}”${item.source === undefined ? "" : ` · ${item.source}`}`;
    return { Icon: Check, label: labels.ticked, iconTone: "success", note, noteTone: "muted", blocks };
  }
  if (item.mark === "na") {
    const note = item.note === undefined ? labels.naPrefix : `${labels.naPrefix} · ${item.note}`;
    return { Icon: CircleMinus, label: labels.notApplicable, iconTone: "muted", note, noteTone: "muted", blocks };
  }
  if (item.mark === "refused") {
    const note = `${labels.blocks} · ${labels.refused}${item.note === undefined ? "" : `, ${item.note}`}`;
    return { Icon: CircleAlert, label: labels.blocks, iconTone: "warning", note, noteTone: "warning", blocks };
  }
  if (blocks) {
    const note =
      item.note === undefined
        ? `${labels.blocks} · ${labels.unmarked.toLowerCase()}`
        : `${labels.blocks} · ${item.note}`;
    return { Icon: CircleAlert, label: labels.blocks, iconTone: "warning", note, noteTone: "warning", blocks };
  }
  return {
    Icon: Circle,
    label: labels.unmarked,
    iconTone: "muted",
    note: item.note ?? labels.unmarked,
    noteTone: "muted",
    blocks,
  };
}

/** The Before Apply section: a header with the status, then one row per item. */
function ChecklistSection({ checklist }: { readonly checklist: ToolChecklistConfig }) {
  const { items, labels } = checklist;
  const status = checklistStatus(items, labels);
  return (
    <>
      <div className="chat-items-checklist-header flex items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold">{labels.title}</h4>
        <span className={`text-xs ${TONE_CLASS[status.tone]}`}>{status.text}</span>
      </div>
      {items.length === 0 ? null : (
        <ul aria-label={labels.title} className="chat-items-checklist rounded-[10px] border bg-card">
          {items.map((item, index) => {
            const row = checklistRowView(item, labels);
            return (
              <li
                key={item.id}
                data-mark={item.mark}
                data-blocks={row.blocks ? "true" : undefined}
                className={`flex items-start gap-2.5 px-3 py-[9px] ${index === 0 ? "" : "border-t"}`}
              >
                <span
                  role="img"
                  aria-label={row.label}
                  className={`mt-px flex size-4 shrink-0 ${TONE_CLASS[row.iconTone]}`}
                >
                  <row.Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[13px] leading-[1.4]">
                    <span className="mr-1.5 font-mono text-[11px] text-muted-foreground">{item.id}</span>
                    {item.title}
                  </span>
                  {row.note === undefined ? null : (
                    <span className={`text-xs leading-[1.4] ${TONE_CLASS[row.noteTone]}`}>{row.note}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/**
 * The side column: a header with the count and a collapse button, then the body. The body holds
 * the checklist when one is set, then the topics. Items is null while no call gives a list.
 */
function SideItemsPanel({
  config,
  items,
  open,
  onToggle,
}: {
  readonly config: ToolItemsPanelConfig;
  readonly items: readonly ToolItem[] | null;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const count = items?.length ?? 0;
  const struck = config.struckStatuses ?? [];
  // The rail and the header button are different elements, so the focused one unmounts on a
  // keyboard toggle. The shared ref moves focus to the button that replaces it.
  const asideId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const focusAfterToggle = useRef(false);
  useEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    toggleRef.current?.focus();
  }, [open]);
  const toggle = () => {
    focusAfterToggle.current = true;
    onToggle();
  };
  if (!open) {
    return (
      <aside
        id={asideId}
        aria-label={config.title}
        className="chat-items-panel chat-items-side flex min-h-0 w-12 shrink-0 flex-col border-l bg-background"
      >
        <button
          ref={toggleRef}
          type="button"
          aria-expanded={false}
          aria-controls={asideId}
          onClick={toggle}
          className="flex w-full flex-1 flex-col items-center gap-2.5 py-3.5"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          <span className="text-[13px] font-semibold [writing-mode:vertical-rl]">
            {`${config.title} · ${count}`}
          </span>
        </button>
      </aside>
    );
  }
  return (
    <aside
      id={asideId}
      aria-label={config.title}
      className="chat-items-panel chat-items-side flex min-h-0 w-[300px] shrink-0 flex-col border-l bg-background"
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <h3 className="text-[15px] font-semibold">
          {config.title}
          <span className="ml-1.5 font-normal text-muted-foreground">{count}</span>
        </h3>
        <button
          ref={toggleRef}
          type="button"
          aria-label={`Collapse ${config.title}`}
          aria-expanded={true}
          aria-controls={asideId}
          onClick={toggle}
          className="flex size-8 items-center justify-center rounded-lg border"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pb-4">
        {config.checklist === undefined ? null : <ChecklistSection checklist={config.checklist} />}
        {items === null ? null : (
          <>
            {config.checklist === undefined ? null : (
              <h4 className="mt-1.5 text-xs font-semibold">{config.checklist.labels.topics}</h4>
            )}
            <p className="chat-items-summary text-xs text-muted-foreground">
              {toolItemsSummary(items, config.statusLabels)}
            </p>
            <ul className="rounded-[10px] border bg-card">
              {items.map((item, index) => {
            const label = config.statusLabels?.[item.status] ?? item.status;
            const icon = config.statusIcons?.[item.status];
            return (
              <li
                key={index}
                data-status={item.status}
                className={`flex items-start gap-2.5 px-3 py-[9px] ${index === 0 ? "" : "border-t"}`}
              >
                {icon === undefined ? (
                  <span className="mt-px shrink-0 text-xs text-muted-foreground">{label}</span>
                ) : (
                  <span role="img" aria-label={label} className="mt-px flex size-4 shrink-0">
                    {icon}
                  </span>
                )}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={`text-[13px] leading-[1.4]${struck.includes(item.status) ? " text-muted-foreground line-through" : ""}`}
                  >
                    {item.title}
                  </span>
                  {item.note === undefined ? null : (
                    <span className="text-xs leading-[1.4] text-muted-foreground">{item.note}</span>
                  )}
                </span>
              </li>
            );
          })}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
