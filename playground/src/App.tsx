import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  useLocalRuntime,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";

import {
  ActionCard,
  CONTEXT_KIND,
  createChatAdapter,
  createFollowStream,
  createImageAttachmentAdapter,
  mergeContextMessages,
  RemoteTurnNotice,
  Thread,
  formatChatTotal,
  todoWriteItems,
  transcriptToThreadMessages,
  type ActionCardOption,
  type ActionCardRow,
  type ActionCardState,
  type ChatHarnessGroup,
  type ChatModelChoice,
  type CompactTrigger,
  type ToolChecklistConfig,
  type ToolChecklistLabels,
  type MessageSlotProps,
  type ToolItemsPanelConfig,
} from "@shadowsongs-hub/chat";
import { ThemeMenu, ThemeProvider } from "@shadowsongs-hub/ui/theme";
import { FeedbackButton, type FeedbackSend } from "@shadowsongs-hub/ui/feedback";

import {
  COMPACT_AUTO_SCRIPT,
  COMPACT_EARLIER_TURNS,
  COMPACT_IDLE_SCRIPT,
  COMPACT_MANUAL_SCRIPT,
  DISCUSSED_SCRIPT,
  expandableRowMessages,
  groupToolsMessages,
  ITEMS_SCRIPT,
  modelChangeMessages,
  PROPOSE_SCRIPT,
  QUEUE_SCRIPT,
  scriptedFetch,
  TODO_SCRIPT,
} from "./scripted-chat";

const DEFAULT_CHAT_FETCH = scriptedFetch();
const DEFAULT_LABELLED_CHAT_FETCH = scriptedFetch(150, PROPOSE_SCRIPT);
const ITEMS_CHAT_FETCH = scriptedFetch(150, ITEMS_SCRIPT);
const TODO_CHAT_FETCH = scriptedFetch(150, TODO_SCRIPT);
const DISCUSSED_CHAT_FETCH = scriptedFetch(150, DISCUSSED_SCRIPT);
// Slow enough for the queue to fill while the reply streams.
const QUEUE_CHAT_FETCH = scriptedFetch(1000, QUEUE_SCRIPT);
const COMPACT_AUTO_CHAT_FETCH = scriptedFetch(150, COMPACT_AUTO_SCRIPT);
const COMPACT_MANUAL_CHAT_FETCH = scriptedFetch(150, COMPACT_MANUAL_SCRIPT);
const COMPACT_IDLE_CHAT_FETCH = scriptedFetch(150, COMPACT_IDLE_SCRIPT);

/** The items panel's sources: a named tool's list, Claude Code's TodoWrite list, or the side panel. */
type ItemsSource = "named" | "todo" | "discussed";

/** The panel for a named tool, whose input is `{ items: [...] }`. */
const NAMED_ITEMS_PANEL: ToolItemsPanelConfig = {
  toolName: "Scope",
  title: "Scope",
  statusLabels: { in_scope: "In scope", deferred: "Later", out_of_scope: "Out" },
};

/** The panel for TodoWrite, mapped by `todoWriteItems`. */
const TODO_ITEMS_PANEL: ToolItemsPanelConfig = {
  toolName: "TodoWrite",
  title: "Todos",
  statusLabels: { completed: "Done", in_progress: "Doing", pending: "To do" },
  toItems: todoWriteItems,
};

/** The side panel of the idea chat: the board's statuses, with the out-of-scope row struck. */
const DISCUSSED_ITEMS_PANEL: ToolItemsPanelConfig = {
  toolName: "Discussed",
  title: "Discussed",
  statusLabels: { in_scope: "In scope", open: "Open", out_of_scope: "Out of scope" },
  placement: "side",
  struckStatuses: ["out_of_scope"],
  statusIcons: {
    in_scope: (
      <svg
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="#a6d189"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 6 9 17l-5-5" />
      </svg>
    ),
    open: (
      <svg
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="#e5c890"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5" />
        <path d="M12 16h.01" />
      </svg>
    ),
    out_of_scope: (
      <svg
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="#a5adce"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </svg>
    ),
  },
};

/** The Before Apply labels for the review board demo. */
const CHECKLIST_LABELS: ToolChecklistLabels = {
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

const CHECKLIST_NA_NOTE = "Nothing was moved out of v1.";
const CHECKLIST_SHAPE_NOTE = "All work is in HARN and the ui registry, both named in the shape.";
const CHECKLIST_REUSE_QUOTE = "Keep the existing chat panel, do not add a new one.";

/** The Checklist select's values: off, or one of the four board states. */
type ChecklistState = "off" | "unticked" | "ticked" | "allMarked" | "blocked";

/** The four Before Apply boards of the Ideas page, with the seven items each (C1 to C8, no C5). */
const CHECKLIST_BOARDS: Record<Exclude<ChecklistState, "off">, ToolChecklistConfig> = {
  unticked: {
    labels: CHECKLIST_LABELS,
    items: [
      { id: "C1", title: "No open topic", mark: "unmarked", note: "3 topics open" },
      { id: "C2", title: "UI boards approved", mark: "unmarked" },
      { id: "C3", title: "Logic stated", mark: "unmarked" },
      { id: "C4", title: "Later work filed", mark: "unmarked" },
      { id: "C6", title: "Reuse named", mark: "unmarked" },
      { id: "C7", title: "Assumptions confirmed", mark: "unmarked" },
      { id: "C8", title: "Other projects filed", mark: "unmarked" },
    ],
  },
  ticked: {
    labels: CHECKLIST_LABELS,
    items: [
      { id: "C1", title: "No open topic", mark: "unmarked", note: "1 topic open" },
      { id: "C2", title: "UI boards approved", mark: "ticked", note: "Approve the board.", source: "you, 14:02" },
      { id: "C3", title: "Logic stated", mark: "unmarked" },
      { id: "C4", title: "Later work filed", mark: "unmarked" },
      { id: "C6", title: "Reuse named", mark: "ticked", note: CHECKLIST_REUSE_QUOTE, source: "you, 14:05" },
      { id: "C7", title: "Assumptions confirmed", mark: "unmarked" },
      { id: "C8", title: "Other projects filed", mark: "unmarked" },
    ],
  },
  allMarked: {
    labels: CHECKLIST_LABELS,
    items: [
      { id: "C1", title: "No open topic", mark: "ticked", note: "No, keep O1.", source: "you, 14:20" },
      { id: "C2", title: "UI boards approved", mark: "ticked", note: "Approve the board.", source: "you, 14:02" },
      { id: "C3", title: "Logic stated", mark: "ticked", note: "Yes, agree.", source: "you, 14:11" },
      { id: "C4", title: "Later work filed", mark: "na", note: CHECKLIST_NA_NOTE },
      { id: "C6", title: "Reuse named", mark: "ticked", note: CHECKLIST_REUSE_QUOTE, source: "you, 14:05" },
      { id: "C7", title: "Assumptions confirmed", mark: "ticked", note: "Yes, the agent ticks, not me.", source: "you, 14:13" },
      { id: "C8", title: "Other projects filed", mark: "na", note: CHECKLIST_SHAPE_NOTE },
    ],
  },
  blocked: {
    labels: CHECKLIST_LABELS,
    items: [
      { id: "C1", title: "No open topic", mark: "ticked", note: "No open topic left.", source: "you, 14:07" },
      { id: "C2", title: "UI boards approved", mark: "ticked", note: "Approve the board.", source: "you, 14:02" },
      { id: "C3", title: "Logic stated", mark: "unmarked", blocks: true },
      { id: "C4", title: "Later work filed", mark: "na", note: CHECKLIST_NA_NOTE },
      { id: "C6", title: "Reuse named", mark: "ticked", note: CHECKLIST_REUSE_QUOTE, source: "you, 14:05" },
      { id: "C7", title: "Assumptions confirmed", mark: "refused", note: "quote not found" },
      { id: "C8", title: "Other projects filed", mark: "na", note: CHECKLIST_SHAPE_NOTE },
    ],
  },
};

const FAKE_REPLIES = ["ok", "413", "422", "429", "reject"] as const;
type FakeReply = (typeof FAKE_REPLIES)[number];

/** A stand-in for the feedback endpoint. It answers after 600 ms with the chosen reply. */
function fakeFeedbackSend(reply: FakeReply): FeedbackSend {
  return () =>
    new Promise((resolve, reject) => {
      setTimeout(() => {
        if (reply === "reject") reject(new Error("offline"));
        else if (reply === "ok") resolve({ ok: true });
        else resolve({ ok: false, status: Number(reply) });
      }, 600);
    });
}

const feedbackContext = () => ({ app_mode: "playground" });

// The playground has no remark-gfm of its own, so the plugin list holds only the example plugin.
// An app that keeps GFM passes `[remarkGfm, ...]` here instead.

interface TextNode {
  readonly type: string;
  value?: string;
  readonly children?: TextNode[];
}

/** A remark plugin that renames one word in the reply text. A plugin is a function that returns a tree transformer. */
function renameWord(from: string, to: string) {
  const rename = (node: TextNode): void => {
    if (node.type === "text" && node.value !== undefined) {
      node.value = node.value.replaceAll(from, to);
    }
    node.children?.forEach(rename);
  };
  return () => (tree: TextNode) => {
    rename(tree);
  };
}

const REMARK_PLUGINS = [renameWord("two", "2")];

/** Styles bold text in the reply. Other markdown elements keep their defaults. */
const MARKDOWN_COMPONENTS = {
  strong: ({ children }: { readonly children?: ReactNode }) => (
    <strong className="font-semibold text-link">{children}</strong>
  ),
};

function UserHeader() {
  return <p className="text-xs text-muted-foreground">You</p>;
}

function UserFooter() {
  return <p className="text-xs text-muted-foreground">Sent</p>;
}

function AssistantHeader() {
  return <p className="text-xs text-muted-foreground">Assistant</p>;
}

function AssistantFooter({ message }: MessageSlotProps) {
  return <p className="text-xs text-muted-foreground">{message.content.length} parts</p>;
}

/** Static chips above the composer input. */
function ChipRow() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {["Notes.md", "Intro"].map((chip) => (
        <span key={chip} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
          {chip}
        </span>
      ))}
    </div>
  );
}

/** The labelled thread's speaker names. */
const SPEAKERS = { user: "You", assistant: "Agent" } as const;

/** The choices of the labelled thread's model picker. */
const MODELS = ["opus", "sonnet"];
const EFFORTS = ["low", "max"];
/** The harness-grouped picker's choices. Each model has its own efforts; an empty list has none. */
const HARNESS_GROUPS: ChatHarnessGroup[] = [
  {
    harness: "claude-code",
    label: "Claude Code",
    models: [
      { model: "opus", efforts: ["low", "medium", "high", "max"] },
      { model: "sonnet", efforts: ["low", "medium", "high", "max"] },
    ],
  },
  {
    harness: "agy",
    label: "agy",
    models: [
      { model: "gemini-4-neon", efforts: ["low", "high"] },
      { model: "gemini-4-flash", efforts: [] },
    ],
  },
];

/** The cost each finished turn adds to the chat total. A fixed demo amount, not a price. */
const FAKE_COST_PER_TURN = 0.37;
/** The tokens each finished turn adds to the chat total. A fixed demo amount. */
const FAKE_TOKENS_PER_TURN = 1200;

/** The empty-thread template of the labelled thread, when its Empty template control is on. */
const EMPTY_TEMPLATE = "Name the note.\nSay what it is for.";

/** The answers of the playground's fake proposal server. Every third apply is refused. */
let applyCount = 0;

/** A stand-in for the proposal endpoint. It answers after 600 ms. */
function fakeProposalAnswer(
  action: "apply" | "deny" | "undo",
): Promise<{ readonly ok: boolean; readonly reason?: string }> {
  return new Promise((resolve) => {
    setTimeout(() => {
      if (action !== "apply") {
        resolve({ ok: true });
        return;
      }
      applyCount += 1;
      resolve(applyCount % 3 === 0 ? { ok: false, reason: "Another edit holds the note." } : { ok: true });
    }, 600);
  });
}

/** The scripted `Propose` tool, drawn as an action card whose state the fake server sets. */
function ProposeCard({ args }: ToolCallMessagePartProps) {
  const path = typeof args.path === "string" ? args.path : "";
  const [state, setState] = useState<ActionCardState>("pending");
  const [reason, setReason] = useState<string | null>(null);
  return (
    <div data-testid="propose-card">
      <ActionCard
        title="Rename the note"
        state={state}
        reason={reason}
        onApply={async () => {
          const answer = await fakeProposalAnswer("apply");
          setReason(answer.reason ?? null);
          setState(answer.ok ? "applied" : "refused");
        }}
        onDeny={async () => {
          await fakeProposalAnswer("deny");
          setState("denied");
        }}
        onUndo={async () => {
          await fakeProposalAnswer("undo");
          setState("pending");
        }}
      >
        <p className="text-xs text-muted-foreground">{path}</p>
      </ActionCard>
    </div>
  );
}

/** The shape of one decision board of the "Decision cards" loader (design "UI boards"). */
interface DecisionBoard {
  readonly id: string;
  readonly title: string;
  readonly label: string;
  readonly meta: string;
  readonly state: ActionCardState;
  readonly result?: ReactNode;
  readonly options?: readonly ActionCardOption[];
  readonly answer?: boolean;
  readonly rows?: readonly ActionCardRow[];
  /** Draws the one-line row (`resolvedRow`) of boards ar1 to ar3. */
  readonly resolvedRow?: boolean;
  /** The labels of the row, such as `Undone` for a denied row. */
  readonly labels?: { readonly denied?: string; readonly refused?: string };
  /** Applied row only: Undo settles to the undone row (ar2). */
  readonly undoes?: boolean;
  /** The compact question layout of boards iq1 and iq2. */
  readonly compact?: boolean;
  /** The compact question code, such as `Q1`. */
  readonly question?: string;
  /** One compact question card per entry, under the board's message text (iq1, iq2). */
  readonly questions?: readonly {
    readonly question: string;
    readonly state?: ActionCardState;
    readonly result?: ReactNode;
  }[];
  /** The exact call below a compact approval line (ca1, cx1). */
  readonly call?: ReactNode;
  /** The reason text of a closed or expired compact line (cx1). */
  readonly reason?: string;
}

/** The trailing link of the applied and undone rows (ar1, ar2). */
const ROADMAP_LINK = <a href="#" className="text-foreground">See on roadmap</a>;

const UNDONE_LABELS = { denied: "Undone" } as const;

const PLAN_OPTIONS: readonly ActionCardOption[] = [
  { id: "O1", text: "Draw Chat-GateCard boards first, then plan from them", recommended: true },
  { id: "O2", text: "Copy the proposal card, no new board" },
];

const ROUTE_OPTIONS: readonly ActionCardOption[] = [
  { id: "O1", text: "The shared chat route", recommended: true },
  { id: "O2", text: "A new ticket chat route" },
];

const APPROVAL_ROWS: readonly ActionCardRow[] = [
  { label: "close_item", text: "PROJ-1206 Server agent behaviour" },
  { label: "outcome", text: "done · completed" },
  { label: "note", text: "every child is done or handed off" },
];

const PLAN_GATE = {
  title: "Which board does the chat gate card build from?",
  label: "Needs your decision · plan",
  meta: "PROJ-1270 · planner",
  options: PLAN_OPTIONS,
} as const;

const APPROVAL = {
  title: "Close the epic PROJ-1206",
  label: "Needs your OK · protected write",
  meta: "PROJ-1206 · protected",
  rows: APPROVAL_ROWS,
} as const;

/** The options of the inline questions (iq1, iq2). The text stays in the agent's message. */
const INLINE_OPTIONS: readonly ActionCardOption[] = [
  { id: "O1", text: "The service account", recommended: true },
  { id: "O2", text: "My personal token" },
];

/** The question codes of the two inline question cards (iq1). */
const INLINE_QUESTIONS = [{ question: "Q1" }, { question: "Q2" }] as const;

/** The exact call below the compact approval line (ca1, cx1). */
const CLOSE_CALL = "close_item PROJ-1206 · outcome done · completed";

/** The iq1 and iq2 question text, which the app renders as the agent's message. */
const INLINE_TEXT = [
  "Q1 Which token should the agent use to read private packages?",
  "O1 The service account (recommended)",
  "O2 My personal token",
  "",
  "Q2 Where should the answer be recorded?",
  "O1 In the ticket (recommended)",
  "O2 In the chat only",
].join("\n");

/** The console decision boards: gc1 to gc5, ac1 to ac4, ar1 to ar3, then the compact iq1, iq2, ca1 and cx1. */
const DECISION_BOARDS: readonly DecisionBoard[] = [
  { id: "gc1", ...PLAN_GATE, state: "pending" },
  {
    id: "gc2",
    title: "Start PROJ-1265",
    label: "Needs your OK · run request",
    meta: "PROJ-1265 · 1 change",
    state: "pending",
    rows: [{ label: "PROJ-1265 · status", text: "Proposed → Ready, so the runner plans and builds it" }],
  },
  {
    id: "gc3",
    title: "Which GitHub token should the agents use to read packages?",
    label: "Needs your answer · operate",
    meta: "PROJ-1176 · operator",
    state: "pending",
    answer: true,
  },
  { id: "gc4", ...PLAN_GATE, state: "applied", result: "Answered O1. PROJ-1270 goes back to the planner." },
  {
    id: "gc5",
    title: "Which route does the Inbox ticket chat use?",
    label: "Needs your decision · plan",
    meta: "PROJ-1268 · planner",
    options: ROUTE_OPTIONS,
    state: "refused",
    result: "Answer refused: this gate was answered in the Inbox. Nothing changed.",
  },
  { id: "ac1", ...APPROVAL, state: "pending" },
  { id: "ac2", ...APPROVAL, state: "applied", result: "Applied. PROJ-1206 closed." },
  { id: "ac3", ...APPROVAL, state: "denied", result: "Denied. Nothing changed." },
  {
    id: "ac4",
    ...APPROVAL,
    state: "refused",
    result: "Apply refused: this approval expired when the turn ended. Ask the agent again. Nothing changed.",
  },
  { id: "ar1", ...APPROVAL, state: "applied", resolvedRow: true, labels: UNDONE_LABELS, undoes: true, result: ROADMAP_LINK },
  { id: "ar2", ...APPROVAL, state: "denied", resolvedRow: true, labels: UNDONE_LABELS, result: ROADMAP_LINK },
  { id: "ar3", ...APPROVAL, state: "denied", resolvedRow: true, result: "Nothing changed" },
  {
    id: "iq1",
    title: "Which token should the agent read packages with?",
    label: "",
    meta: "",
    state: "pending",
    compact: true,
    options: INLINE_OPTIONS,
    questions: INLINE_QUESTIONS,
  },
  {
    id: "iq2",
    title: "Which token should the agent read packages with?",
    label: "",
    meta: "",
    state: "applied",
    compact: true,
    options: INLINE_OPTIONS,
    questions: [
      { question: "Q1", state: "applied", result: "O1 · chip" },
      { question: "Q2", state: "applied", result: "O2 + note · your reply" },
    ],
  },
  { id: "ca1", ...APPROVAL, state: "pending", compact: true, call: CLOSE_CALL },
  {
    id: "cx1",
    ...APPROVAL,
    state: "refused",
    compact: true,
    labels: { refused: "Expired" },
    reason: "The turn ended before you answered. Ask the agent again.",
    call: CLOSE_CALL,
  },
];

/** A stand-in for the decision endpoint. It answers after 600 ms. */
function fakeDecisionAnswer(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 600));
}

/** One decision board. A pending board answers through the fake endpoint, then refreshes busy for 300 ms. */
function DecisionBoardCard({ board }: { readonly board: DecisionBoard }) {
  const [state, setState] = useState<ActionCardState>(board.state);
  const [result, setResult] = useState<ReactNode>(board.result);
  const [busy, setBusy] = useState(false);
  // The action settles after the fake answer. The app then refreshes, busy, for 300 ms more.
  const settle = async (next: { readonly state: ActionCardState; readonly result: ReactNode }) => {
    await fakeDecisionAnswer();
    setBusy(true);
    setTimeout(() => {
      setState(next.state);
      setResult(next.result);
      setBusy(false);
    }, 300);
  };
  const shared = { title: board.title, state, busy, label: board.label, meta: board.meta };
  const answered = { state: "applied", result: "Answered O1. PROJ-1270 goes back to the planner." } as const;
  const approved = { state: "applied", result: "Applied. PROJ-1206 closed." } as const;
  const denied = { state: "denied", result: "Denied. Nothing changed." } as const;
  const sent = { state: "applied", result: "Answered. PROJ-1176 goes back to the operator." } as const;
  const undone = { state: "denied", result: ROADMAP_LINK } as const;
  const outcome =
    board.reason !== undefined
      ? { reason: board.reason }
      : { result: state === "pending" ? undefined : result };
  const questionOptions = board.options;
  if (board.questions !== undefined && questionOptions !== undefined) {
    return (
      <div data-testid={`decision-${board.id}`} className="flex flex-col">
        {board.questions.map((entry) => (
          <ActionCard
            key={entry.question}
            title={board.title}
            state={entry.state ?? board.state}
            busy={busy}
            compact
            question={entry.question}
            options={questionOptions}
            result={entry.result}
          />
        ))}
      </div>
    );
  }
  return (
    <div data-testid={`decision-${board.id}`}>
      {board.options !== undefined ? (
        <ActionCard
          {...shared}
          result={state === "pending" ? undefined : result}
          options={board.options}
          onPick={() => settle(answered)}
        />
      ) : board.answer === true ? (
        <ActionCard {...shared} result={state === "pending" ? undefined : result} onSend={() => settle(sent)} />
      ) : (
        <ActionCard
          {...shared}
          {...outcome}
          compact={board.compact}
          rows={board.rows}
          resolvedRow={board.resolvedRow}
          labels={board.labels}
          onApply={() => settle(approved)}
          onDeny={() => settle(denied)}
          onUndo={board.undoes === true ? () => settle(undone) : undefined}
        >
          {board.call}
        </ActionCard>
      )}
    </div>
  );
}

/** The tool view of the "Decision cards" loader. Each call's `board` names the board it draws. */
function DecisionGallery({ args }: ToolCallMessagePartProps) {
  const board = DECISION_BOARDS.find((candidate) => candidate.id === args.board);
  return board === undefined ? null : <DecisionBoardCard board={board} />;
}

const LABELLED_TOOLS = { Propose: ProposeCard, DecisionGallery };

/** Rendered after the last message of the labelled thread. */
function LabelledFooter() {
  return <p className="px-1 text-xs text-muted-foreground">End of the thread.</p>;
}

/** A plain toggle button for the view switch. */
function ViewButton({
  pressed,
  onClick,
  children,
}: {
  readonly pressed: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`rounded-md border px-3 py-1 text-sm ${pressed ? "bg-muted font-medium" : "bg-transparent"}`}
    >
      {children}
    </button>
  );
}

/** A labelled checkbox for one playground control. */
function Toggle({
  label,
  checked,
  onChange,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-1.5">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** The labelled thread's controls: the new chat features, one control each. */
function LabelledPanel({ chatFetch }: { readonly chatFetch: typeof fetch }) {
  const [readOnly, setReadOnly] = useState(false);
  const [elsewhere, setElsewhere] = useState(false);
  const [headerStrip, setHeaderStrip] = useState(false);
  const [elsewhereStartedAt] = useState(() => new Date().toISOString());
  const [restoring, setRestoring] = useState(false);
  // Counts the action cards loaded, so each load gets fresh message ids and a new card.
  const actionCardLoads = useRef(0);
  const decisionCardLoads = useRef(0);
  const [startingTurn, setStartingTurn] = useState(false);
  const [modelPickerOn, setModelPickerOn] = useState(false);
  const [modelSwitchOn, setModelSwitchOn] = useState(false);
  const [harnessOn, setHarnessOn] = useState(false);
  const [modelChoice, setModelChoice] = useState<ChatModelChoice>({ model: "opus", effort: "low" });
  const [totalOn, setTotalOn] = useState(false);
  const [totalHeaderOn, setTotalHeaderOn] = useState(false);
  const [turnsEnded, setTurnsEnded] = useState(0);
  const [templateOn, setTemplateOn] = useState(false);
  const [compact, setCompact] = useState(false);
  const [itemsOn, setItemsOn] = useState(false);
  const [itemsSource, setItemsSource] = useState<ItemsSource>("named");
  const [checklistState, setChecklistState] = useState<ChecklistState>("off");
  const [queueOn, setQueueOn] = useState(false);
  const [copyOn, setCopyOn] = useState(false);
  const [expandOn, setExpandOn] = useState(false);
  const [groupOn, setGroupOn] = useState(false);
  // The attach toggle turns on the Thread prop and the runtime's adapter together.
  const [attachOn, setAttachOn] = useState(false);
  const [integratedOn, setIntegratedOn] = useState(false);
  const [measureOn, setMeasureOn] = useState(false);
  const attachments = useMemo(() => createImageAttachmentAdapter(), []);
  // The queue reply reads the switch at each send, as the items panel does.
  const queueRef = useRef(queueOn);
  useEffect(() => {
    queueRef.current = queueOn;
  }, [queueOn]);
  // The "Compact" loaders set the trigger, and the next send takes it and draws that compact reply.
  const compactTriggerRef = useRef<CompactTrigger | null>(null);
  const itemsMode = itemsOn ? itemsSource : "off";
  // The Checklist select adds the board's checklist to the Discussed panel only (design D8).
  const discussedPanel: ToolItemsPanelConfig =
    checklistState === "off"
      ? DISCUSSED_ITEMS_PANEL
      : { ...DISCUSSED_ITEMS_PANEL, checklist: CHECKLIST_BOARDS[checklistState] };
  // The chat fetch reads the mode at each send, so the reply matches the panel's source.
  const itemsModeRef = useRef(itemsMode);
  useEffect(() => {
    itemsModeRef.current = itemsMode;
  }, [itemsMode]);
  // The adapter and the follow stream share one session store, as the app's own would.
  const { adapter, follow } = useMemo(() => {
    let sessionId: string | null = null;
    const session = {
      load: () => sessionId,
      save: (next: string | null) => {
        sessionId = next;
      },
    };
    return {
      adapter: createChatAdapter({
        endpoint: () => "/api/chat",
        body: (request) => request,
        session,
        fetch: (input, init) => {
          const mode = itemsModeRef.current;
          const compactTrigger = compactTriggerRef.current;
          compactTriggerRef.current = null;
          const fetchReply = compactTrigger === "auto"
            ? COMPACT_AUTO_CHAT_FETCH
            : compactTrigger === "manual"
              ? COMPACT_MANUAL_CHAT_FETCH
              : compactTrigger === "idle"
                ? COMPACT_IDLE_CHAT_FETCH
              : queueRef.current
                ? QUEUE_CHAT_FETCH
                : mode === "todo"
              ? TODO_CHAT_FETCH
              : mode === "discussed"
                ? DISCUSSED_CHAT_FETCH
                : mode === "named"
                  ? ITEMS_CHAT_FETCH
                  : chatFetch;
          return fetchReply(input, init);
        },
        onRunEnded: () => setTurnsEnded((count) => count + 1),
      }),
      follow: {
        endpoint: () => "/api/chat/stream",
        session,
        // The playground shows nothing when a follow cannot run.
        onUnavailable: () => {},
        fetch: chatFetch,
      },
    };
  }, [chatFetch]);
  const runtime = useLocalRuntime(adapter, attachOn ? { adapters: { attachments } } : undefined);
  const pickerLists = harnessOn ? { harnesses: HARNESS_GROUPS } : { models: MODELS, efforts: EFFORTS };
  const chatTotalValue = {
    model: modelChoice.model,
    effort: modelChoice.effort,
    tokens: turnsEnded * FAKE_TOKENS_PER_TURN,
    costUsd: turnsEnded * FAKE_COST_PER_TURN,
  };

  /** Replaces the thread with two adjacent context rows, merged into one, and a bubble. */
  function loadContextRows() {
    const now = new Date().toISOString();
    runtime.thread.reset(
      mergeContextMessages([
        {
          id: "context-1",
          role: "user",
          content: [{ type: "text", text: "Note: the intro is long." }],
          metadata: { custom: { kind: CONTEXT_KIND, time: now } },
        },
        {
          id: "context-2",
          role: "user",
          content: [{ type: "text", text: "Note: the Edit step needs a path." }],
          metadata: { custom: { kind: CONTEXT_KIND, time: now } },
        },
        {
          id: "bubble-1",
          role: "user",
          content: [{ type: "text", text: "Shorten the intro." }],
          metadata: { custom: { time: now } },
        },
      ]),
    );
  }

  /** Replaces the thread with three replies that draw the code block boards: a bash block, long bash and a python block. */
  function loadCodeBlockReply() {
    runtime.thread.reset([
      {
        id: "codeblock-question-1",
        role: "user",
        content: [{ type: "text", text: "How do I pull the latest service build?" }],
      },
      {
        id: "codeblock-reply-1",
        role: "assistant",
        content: [
          {
            type: "text",
            text: [
              "Run these on the host. The pull only moves forward.",
              "",
              "```bash",
              "cd /opt/service",
              "git pull --ff-only origin main",
              "# Restart the service on the new image",
              "docker compose up -d service",
              "```",
              "",
              "The service restarts on the new image.",
            ].join("\n"),
          },
        ],
      },
      {
        id: "codeblock-question-2",
        role: "user",
        content: [{ type: "text", text: "Show the error summary for the last day." }],
      },
      {
        id: "codeblock-reply-2",
        role: "assistant",
        content: [
          {
            type: "text",
            text: [
              "This command counts the errors and warnings from the last 24 hours.",
              "",
              "```bash",
              'docker logs service --since 24h 2>&1 | grep -E "ERROR|WARN" | awk \'{print $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12}\' | sort | uniq -c | sort -rn | head -n 50 > /tmp/service-errors-2026-11-12.txt',
              "```",
              "",
              "```",
              "run 4821 finished: 3 failed, 0 pending",
              "```",
            ].join("\n"),
          },
        ],
      },
      {
        id: "codeblock-question-3",
        role: "user",
        content: [{ type: "text", text: "Show the retry helper." }],
      },
      {
        id: "codeblock-reply-3",
        role: "assistant",
        content: [
          {
            type: "text",
            text: [
              "The helper retries a call with a longer wait after each failure.",
              "",
              "```python",
              "import time",
              "",
              "def retry(call, attempts=3):",
              "    # Wait longer after each failed attempt.",
              "    for n in range(attempts):",
              "        try:",
              "            return call()",
              "        except OSError:",
              "            time.sleep(2 ** n)",
              '    raise RuntimeError("gave up after 3 tries")',
              "```",
            ].join("\n"),
          },
        ],
      },
    ]);
  }

  /** Replaces the thread with a reply that calls the scripted Propose tool, drawn as an action card. */
  function loadActionCard() {
    actionCardLoads.current += 1;
    const load = actionCardLoads.current;
    runtime.thread.reset([
      {
        id: `action-question-${load}`,
        role: "user",
        content: [{ type: "text", text: "Retitle the note." }],
      },
      {
        id: `action-reply-${load}`,
        role: "assistant",
        content: [
          { type: "text", text: "I propose a new title for the note." },
          {
            type: "tool-call",
            toolCallId: `action-propose-${load}`,
            toolName: "Propose",
            args: { path: "Playground/Notes.md" },
            result: "proposed",
          },
        ],
      },
    ]);
  }

  /** Replaces the thread with a reply that calls the DecisionGallery tool once per board. */
  function loadDecisionCards() {
    decisionCardLoads.current += 1;
    const load = decisionCardLoads.current;
    runtime.thread.reset([
      {
        id: `decision-question-${load}`,
        role: "user",
        content: [{ type: "text", text: "Show the decision cards." }],
      },
      {
        id: `decision-reply-${load}`,
        role: "assistant",
        content: [
          { type: "text", text: `${INLINE_TEXT}\n\nThe console decision cards, gate card and approval card.` },
          ...DECISION_BOARDS.map((board) => ({
            type: "tool-call" as const,
            toolCallId: `decision-${board.id}-${load}`,
            toolName: "DecisionGallery",
            args: { board: board.id },
            result: "shown",
          })),
        ],
      },
    ]);
  }

  /**
   * Replaces the thread with the earlier turns as a transcript, then sends a message. Its reply is
   * the compact reply: the marker, then the next text.
   */
  function loadCompact(trigger: CompactTrigger) {
    runtime.thread.reset(transcriptToThreadMessages(COMPACT_EARLIER_TURNS));
    compactTriggerRef.current = trigger;
    void runtime.thread.append({ role: "user", content: [{ type: "text", text: "Where do we start next?" }] });
  }

  /**
   * Replaces the thread with four operator turns, each stamped with its model and effort: a model change, an effort-only change, and an unchanged turn.
   */
  function loadModelChange() {
    runtime.thread.reset(modelChangeMessages());
  }

  /** Restores a running turn's question, then re-attaches to its reply through the follow GET. */
  function reattach() {
    runtime.thread.reset([
      {
        id: "reattach-question",
        role: "user",
        content: [{ type: "text", text: "Summarise the note." }],
      },
    ]);
    void runtime.thread.resumeRun({
      parentId: "reattach-question",
      stream: createFollowStream(follow),
    });
  }

  return (
    <section aria-label="Labelled thread" data-testid="labelled-panel" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} />
          Read-only
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={elsewhere}
            onChange={(e) => setElsewhere(e.target.checked)}
          />
          Running elsewhere
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={headerStrip}
            onChange={(e) => setHeaderStrip(e.target.checked)}
          />
          Header strip
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={restoring} onChange={(e) => setRestoring(e.target.checked)} />
          Restoring
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={startingTurn}
            onChange={(e) => setStartingTurn(e.target.checked)}
          />
          Starting turn
        </label>
        <Toggle label="Model picker" checked={modelPickerOn} onChange={setModelPickerOn} />
        <Toggle label="Model switch dialog" checked={modelSwitchOn} onChange={setModelSwitchOn} />
        <Toggle label="Harness groups" checked={harnessOn} onChange={setHarnessOn} />
        <Toggle label="Chat total" checked={totalOn} onChange={setTotalOn} />
        <Toggle label="Total in header" checked={totalHeaderOn} onChange={setTotalHeaderOn} />
        <Toggle label="Empty template" checked={templateOn} onChange={setTemplateOn} />
        <Toggle label="Compact" checked={compact} onChange={setCompact} />
        <Toggle label="Items panel" checked={itemsOn} onChange={setItemsOn} />
        <Toggle label="Queue while replying" checked={queueOn} onChange={setQueueOn} />
        <Toggle label="Attach images" checked={attachOn} onChange={setAttachOn} />
        <Toggle label="Copy and highlight" checked={copyOn} onChange={setCopyOn} />
        <Toggle label="Expandable tools" checked={expandOn} onChange={setExpandOn} />
        <Toggle label="Group tools" checked={groupOn} onChange={setGroupOn} />
        <Toggle label="Integrated composer" checked={integratedOn} onChange={setIntegratedOn} />
        <Toggle label="Content measure" checked={measureOn} onChange={setMeasureOn} />
        <select
          aria-label="Items source"
          className="rounded-md border px-1 py-0.5"
          value={itemsSource}
          onChange={(e) => setItemsSource(e.target.value as ItemsSource)}
        >
          <option value="named">Named tool</option>
          <option value="todo">TodoWrite</option>
          <option value="discussed">Discussed</option>
        </select>
        <select
          aria-label="Checklist"
          className="rounded-md border px-1 py-0.5"
          value={checklistState}
          disabled={itemsSource !== "discussed"}
          onChange={(e) => setChecklistState(e.target.value as ChecklistState)}
        >
          <option value="off">Checklist off</option>
          <option value="unticked">Unticked</option>
          <option value="ticked">Ticked</option>
          <option value="allMarked">All marked</option>
          <option value="blocked">Blocked</option>
        </select>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={loadActionCard}>
          Action card
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={loadDecisionCards}>
          Decision cards
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={loadContextRows}>
          Load context rows
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={loadCodeBlockReply}>
          Code block reply
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={() => loadCompact("auto")}>
          Compact
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={() => loadCompact("manual")}>
          Compact by hand
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={() => loadCompact("idle")}>
          Idle compact
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={loadModelChange}>
          Model change
        </button>
        <button
          type="button"
          className="rounded-md border px-2 py-0.5"
          onClick={() => runtime.thread.reset(expandableRowMessages())}
        >
          Tool rows
        </button>
        <button
          type="button"
          className="rounded-md border px-2 py-0.5"
          onClick={() => runtime.thread.reset(groupToolsMessages())}
        >
          Tool group
        </button>
        <button type="button" className="rounded-md border px-2 py-0.5" onClick={reattach}>
          Re-attach
        </button>
      </div>
      <AssistantRuntimeProvider runtime={runtime}>
        {totalHeaderOn ? (
          <p className="font-mono text-xs text-muted-foreground" title="This chat so far">
            {formatChatTotal(chatTotalValue)}
          </p>
        ) : null}
        <div className="flex h-[32rem] flex-col overflow-hidden rounded-md border">
          {elsewhere ? (
            <RemoteTurnNotice
              label="A turn runs elsewhere."
              startedAt={elsewhereStartedAt}
              placement={headerStrip ? "strip" : "box"}
              onStop={() =>
                // The wait shows the pending Stop for a moment, as a slow server would.
                new Promise<void>((resolve) => {
                  setTimeout(() => {
                    setElsewhere(false);
                    resolve();
                  }, 1500);
                })
              }
            />
          ) : null}
          <Thread
            restoring={restoring}
            readOnly={readOnly}
            disabled={elsewhere}
            speakers={SPEAKERS}
            composerLabel="Ask the agent"
            toolsByName={LABELLED_TOOLS}
            footer={<LabelledFooter />}
            showMessageTime
            modelChangeLine
            messageQueue={queueOn}
            attachments={attachOn}
            copyAndHighlight={copyOn}
            expandableTools={expandOn}
            groupTools={groupOn}
            integratedComposer={integratedOn}
            contentMeasure={measureOn}
            startingTurn={startingTurn}
            draftKey="playground-labelled"
            density={compact ? "compact" : "comfortable"}
            modelPicker={
              modelSwitchOn
                ? {
                    ...pickerLists,
                    value: modelChoice,
                    onChange: setModelChoice,
                    mode: "dialog",
                    tokens: 48200,
                  }
                : modelPickerOn
                  ? { ...pickerLists, value: modelChoice, onChange: setModelChoice }
                  : undefined
            }
            chatTotal={totalOn && !totalHeaderOn ? chatTotalValue : undefined}
            emptyTemplate={templateOn ? EMPTY_TEMPLATE : undefined}
            itemsPanel={
              itemsMode === "named"
                ? NAMED_ITEMS_PANEL
                : itemsMode === "todo"
                  ? TODO_ITEMS_PANEL
                  : itemsMode === "discussed"
                    ? discussedPanel
                    : undefined
            }
          />
        </div>
      </AssistantRuntimeProvider>
    </section>
  );
}

export function App({
  chatFetch = DEFAULT_CHAT_FETCH,
  labelledChatFetch = DEFAULT_LABELLED_CHAT_FETCH,
}: {
  readonly chatFetch?: typeof fetch;
  readonly labelledChatFetch?: typeof fetch;
}) {
  const [fakeReply, setFakeReply] = useState<FakeReply>("ok");
  // The attach toggle turns on the Thread prop and the runtime's adapter together.
  const [attachOn, setAttachOn] = useState(false);
  const [copyOn, setCopyOn] = useState(false);
  const [expandOn, setExpandOn] = useState(false);
  const [groupOn, setGroupOn] = useState(false);
  const [integratedOn, setIntegratedOn] = useState(false);
  const [measureOn, setMeasureOn] = useState(false);
  const [modelChangeShown, setModelChangeShown] = useState(false);
  const attachments = useMemo(() => createImageAttachmentAdapter(), []);
  const [view, setView] = useState<"default" | "labelled">("default");
  const adapter = useMemo(() => {
    let sessionId: string | null = null;
    return createChatAdapter({
      endpoint: () => "/api/chat",
      body: (request) => request,
      session: {
        load: () => sessionId,
        save: (next) => {
          sessionId = next;
        },
      },
      fetch: chatFetch,
    });
  }, [chatFetch]);
  const runtime = useLocalRuntime(adapter, attachOn ? { adapters: { attachments } } : undefined);

  return (
    <ThemeProvider config={{ storagePrefix: "playground" }}>
      <header className="flex items-center justify-between border-b bg-sidebar px-6 py-3 text-sidebar-foreground">
        <h1 className="text-lg font-semibold">Playground</h1>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-sm">
            Fake reply
            <select
              value={fakeReply}
              onChange={(event) => setFakeReply(event.target.value as FakeReply)}
              className="rounded-md border border-input bg-background px-2 py-1 text-sm text-foreground"
            >
              {FAKE_REPLIES.map((reply) => (
                <option key={reply} value={reply}>
                  {reply}
                </option>
              ))}
            </select>
          </label>
          <FeedbackButton send={fakeFeedbackSend(fakeReply)} context={feedbackContext} />
          <ThemeMenu />
        </div>
      </header>
      <main className="space-y-3 p-6">
        <p className="text-muted-foreground">Muted text on the page background.</p>
        <p>
          A <a className="text-link underline">link</a> and a{" "}
          <code className="rounded-sm bg-code px-1">code span</code>.
        </p>
        <div className="rounded-md border bg-card p-4 text-card-foreground">A card.</div>
        <div className="flex gap-2" role="group" aria-label="Thread view">
          <ViewButton pressed={view === "default"} onClick={() => setView("default")}>
            Default thread
          </ViewButton>
          <ViewButton pressed={view === "labelled"} onClick={() => setView("labelled")}>
            Labelled thread
          </ViewButton>
        </div>
        {/* Both threads stay mounted, so each keeps its messages when the view changes. */}
        <div hidden={view !== "default"}>
          <AssistantRuntimeProvider runtime={runtime}>
            <label className="mb-2 flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={attachOn}
                onChange={(event) => setAttachOn(event.target.checked)}
              />
              Attach images
            </label>
            <label className="mb-2 flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={copyOn}
                onChange={(event) => setCopyOn(event.target.checked)}
              />
              Copy and highlight
            </label>
            <label className="mb-2 flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={expandOn}
                onChange={(event) => setExpandOn(event.target.checked)}
              />
              Expandable tools
            </label>
            <label className="mb-2 flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={groupOn}
                onChange={(event) => setGroupOn(event.target.checked)}
              />
              Group tools
            </label>
            <label className="mb-2 flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={integratedOn}
                onChange={(event) => setIntegratedOn(event.target.checked)}
              />
              Integrated composer
            </label>
            <label className="mb-2 flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={measureOn}
                onChange={(event) => setMeasureOn(event.target.checked)}
              />
              Content measure
            </label>
            <button
              type="button"
              className="mb-2 rounded-md border px-2 py-0.5 text-sm"
              onClick={() => {
                runtime.thread.reset(modelChangeMessages());
                setModelChangeShown(true);
              }}
            >
              Model change
            </button>
            <button
              type="button"
              className="mb-2 rounded-md border px-2 py-0.5 text-sm"
              onClick={() => runtime.thread.reset(expandableRowMessages())}
            >
              Tool rows
            </button>
            <button
              type="button"
              className="mb-2 rounded-md border px-2 py-0.5 text-sm"
              onClick={() => runtime.thread.reset(groupToolsMessages())}
            >
              Tool group
            </button>
            <div className="flex h-[32rem] flex-col overflow-hidden rounded-md border">
              <Thread
                attachments={attachOn}
                copyAndHighlight={copyOn}
                expandableTools={expandOn}
                groupTools={groupOn}
                integratedComposer={integratedOn}
                contentMeasure={measureOn}
                modelChangeLine
                showMessageTime={modelChangeShown}
                UserMessageHeader={UserHeader}
                UserMessageFooter={UserFooter}
                AssistantMessageHeader={AssistantHeader}
                AssistantMessageFooter={AssistantFooter}
                composerHeader={<ChipRow />}
                input={
                  <ComposerPrimitive.Input
                    className="chat-input max-h-40 min-h-9 flex-1 resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    placeholder="Ask about the note…"
                    aria-label="Message"
                    rows={1}
                  />
                }
                remarkPlugins={REMARK_PLUGINS}
                markdownComponents={MARKDOWN_COMPONENTS}
                draftKey="playground-default"
              />
            </div>
          </AssistantRuntimeProvider>
        </div>
        <div hidden={view !== "labelled"}>
          <LabelledPanel chatFetch={labelledChatFetch} />
        </div>
      </main>
    </ThemeProvider>
  );
}
