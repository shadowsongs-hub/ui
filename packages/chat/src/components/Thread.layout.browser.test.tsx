import type { ComponentProps, ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Vite compiles the Tailwind entry. TypeScript has no declaration for CSS side-effect imports.
// @ts-expect-error -- side-effect CSS import, handled by the Vite plugin
import "./Thread.layout.browser.css";
import { createChatAdapter } from "./chat-run";
import { Thread, type ChatModelPicker, type ThreadSpeakers } from "./Thread";
import type { ToolItemsPanelConfig } from "./ToolItemsPanel";

// Real-browser layout test: jsdom has no layout, so the widths are measured in Chromium with the
// real Tailwind classes. The container is shaped like an app column with no min-w-0.
const CONTAINER_WIDTH = 360;
const CONTAINER_HEIGHT = 640;
const LONG_URL = `https://example.com/${"a".repeat(280)}`;
const LONG_TOKEN = "b".repeat(300);
const LONG_CODE_LINE = "c".repeat(1000);
const LONG_TOOL_PATH = "p/".repeat(150);

const REPLY_TEXT = `Read the note at ${LONG_URL} and the token ${LONG_TOKEN}.`;

const MESSAGES: ThreadMessageLike[] = [
  {
    role: "user",
    content: [{ type: "text", text: `${LONG_CODE_LINE}\n${LONG_URL}\n${LONG_TOKEN}` }],
  },
  {
    role: "assistant",
    content: [
      { type: "tool-call", toolCallId: "t1", toolName: "Read", args: { path: LONG_TOOL_PATH }, result: "ok" },
      {
        type: "text",
        text: `${REPLY_TEXT}\n\n\`\`\`text\n${LONG_CODE_LINE}\n\`\`\``,
      },
    ],
  },
];

/** A runtime with the fixed messages. Nothing is sent, so the fetch is never called. */
function Chat({
  speakers,
  messages = MESSAGES,
  itemsPanel,
  ...thread
}: {
  readonly speakers?: ThreadSpeakers;
  readonly messages?: ThreadMessageLike[];
  readonly itemsPanel?: ToolItemsPanelConfig;
} & Partial<ComponentProps<typeof Thread>>) {
  const adapter = createChatAdapter({
    endpoint: () => "/api/chat",
    body: (request) => request,
    session: { load: () => null, save: () => {} },
    fetch: (async () => new Response("", { status: 200 })) as unknown as typeof fetch,
  });
  const runtime = useLocalRuntime(adapter, { initialMessages: messages });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread speakers={speakers} itemsPanel={itemsPanel} {...thread} />
    </AssistantRuntimeProvider>
  );
}

/** The thread in a 360px column with no min-w-0, the shape of an app that wraps the chat. */
function NarrowApp({
  children,
  width = CONTAINER_WIDTH,
}: {
  readonly children: ReactNode;
  readonly width?: number;
}) {
  return (
    <div data-testid="narrow" style={{ width, height: CONTAINER_HEIGHT, display: "flex" }}>
      <div className="flex flex-col *:shrink-0" style={{ flex: 1 }}>
        {children}
      </div>
    </div>
  );
}

function containerElement(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-testid="narrow"]');
  if (element === null) throw new Error("The narrow container is not rendered");
  return element;
}

async function renderReady(
  speakers?: ThreadSpeakers,
  messages?: ThreadMessageLike[],
  width?: number,
): Promise<HTMLElement> {
  render(
    <NarrowApp width={width}>
      <Chat speakers={speakers} messages={messages} />
    </NarrowApp>,
  );
  // The code block appears once the markdown of the reply has rendered.
  await vi.waitFor(() => {
    if (document.querySelector(".chat-message pre") === null) throw new Error("No code block yet");
  });
  return containerElement();
}

describe.each<[string, ThreadSpeakers | undefined]>([
  ["default", undefined],
  ["labelled", { user: "You", assistant: "Agent" }],
])("Thread with long lines in the %s layout", (_layout, speakers) => {
  it("keeps every message, the page and the composer inside the narrow container", async () => {
    const container = await renderReady(speakers);
    const containerRect = container.getBoundingClientRect();
    const containerRight = containerRect.right;
    const messages = [...document.querySelectorAll<HTMLElement>(".chat-message")];

    expect(messages.length).toBeGreaterThanOrEqual(2);
    for (const message of messages) {
      const rect = message.getBoundingClientRect();
      expect(rect.right, message.className).toBeLessThanOrEqual(containerRight + 1);
      expect(rect.width, message.className).toBeLessThanOrEqual(containerRect.width + 1);
    }

    const viewport = document.querySelector<HTMLElement>(".chat-viewport");
    expect(viewport).not.toBeNull();
    expect(viewport!.scrollWidth).toBeLessThanOrEqual(viewport!.clientWidth + 1);

    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth + 1);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);

    const composer = document.querySelector<HTMLElement>(".chat-composer");
    expect(composer).not.toBeNull();
    expect(composer!.getBoundingClientRect().right).toBeLessThanOrEqual(containerRight + 1);
  });

  it("scrolls the code block inside itself", async () => {
    await renderReady(speakers);
    const pre = document.querySelector<HTMLElement>(".chat-message pre");

    expect(pre).not.toBeNull();
    expect(pre!.scrollWidth).toBeGreaterThan(pre!.clientWidth);
    expect(["auto", "scroll"]).toContain(getComputedStyle(pre!).overflowX);
  });
});

// A tool-only reply and a reply that is only a short code block. In the labelled layout both
// cards are shrink-to-fit, so their width is the width of their content.
const TOOL_PATH = "src/some/fairly/long/path/to/a/file/name.tsx";
const SHORT_CODE = "const value = computeSomething(alpha, beta, gamma, delta);";
const SHRINK_CONTAINER_WIDTH = 700;
const SHRINK_TO_FIT_MESSAGES: ThreadMessageLike[] = [
  {
    role: "assistant",
    content: [{ type: "tool-call", toolCallId: "t2", toolName: "Read", args: { path: TOOL_PATH }, result: "ok" }],
  },
  {
    role: "assistant",
    content: [{ type: "text", text: `Ok.\n\n\`\`\`ts\n${SHORT_CODE}\n\`\`\`` }],
  },
];

describe("Thread shrink-to-fit cards in the labelled layout", () => {
  it("keeps tool lines and short code blocks at their width", async () => {
    await renderReady({ user: "You", assistant: "Agent" }, SHRINK_TO_FIT_MESSAGES, SHRINK_CONTAINER_WIDTH);
    await vi.waitFor(() => {
      if (document.querySelector(".chat-tool span") === null) throw new Error("No tool line yet");
      if (document.querySelector(".chat-message pre") === null) throw new Error("No code block yet");
    });

    const cards = [...document.querySelectorAll<HTMLElement>(".chat-message-card")];
    expect(cards.length).toBe(2);
    for (const card of cards) {
      expect(card.getBoundingClientRect().width, card.className).toBeGreaterThan(300);
    }

    const toolSpan = document.querySelector<HTMLElement>(".chat-tool span");
    expect(toolSpan).not.toBeNull();
    expect(toolSpan!.clientWidth).toBeGreaterThanOrEqual(toolSpan!.scrollWidth);

    const pre = document.querySelector<HTMLElement>(".chat-message pre");
    expect(pre).not.toBeNull();
    expect(pre!.scrollWidth).toBeLessThanOrEqual(pre!.clientWidth + 1);
  });
});

// The side items panel: a 300px column on the right, and a 48px rail once collapsed.
const SIDE_WIDTH = 700;
const SIDE_CALL_MESSAGES: ThreadMessageLike[] = [
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: "s1",
        toolName: "Discussed",
        args: {
          input: {
            items: [
              { title: "Export", status: "in_scope" },
              { title: "Shut down the Plane server", status: "out_of_scope" },
            ],
          },
        },
        result: "ok",
      },
      { type: "text", text: "Done." },
    ],
  },
];
const SIDE_PANEL: ToolItemsPanelConfig = {
  toolName: "Discussed",
  title: "Discussed",
  statusLabels: { in_scope: "In scope", out_of_scope: "Out of scope" },
  placement: "side",
  struckStatuses: ["out_of_scope"],
};

describe("Thread side items panel layout", () => {
  it("draws a 300px aside the height of the thread, and the main column fills the rest", async () => {
    render(
      <NarrowApp width={SIDE_WIDTH}>
        <Chat messages={SIDE_CALL_MESSAGES} itemsPanel={SIDE_PANEL} />
      </NarrowApp>,
    );
    await vi.waitFor(() => {
      if (document.querySelector(".chat-items-side") === null) throw new Error("No side panel yet");
    });

    const root = document.querySelector<HTMLElement>(".chat-thread")!;
    const aside = document.querySelector<HTMLElement>(".chat-items-side")!;
    const main = document.querySelector<HTMLElement>(".chat-thread-main")!;
    const rootRect = root.getBoundingClientRect();
    const asideRect = aside.getBoundingClientRect();
    const mainRect = main.getBoundingClientRect();

    expect(asideRect.width).toBeCloseTo(300, 0);
    expect(asideRect.height).toBeCloseTo(rootRect.height, 0);
    expect(mainRect.width).toBeCloseTo(rootRect.width - asideRect.width, 0);
    expect(mainRect.right).toBeLessThanOrEqual(asideRect.left + 1);
  });

  it("collapses to a 48px rail and gives the width back to the main column", async () => {
    render(
      <NarrowApp width={SIDE_WIDTH}>
        <Chat messages={SIDE_CALL_MESSAGES} itemsPanel={SIDE_PANEL} />
      </NarrowApp>,
    );
    await vi.waitFor(() => {
      if (document.querySelector(".chat-items-side") === null) throw new Error("No side panel yet");
    });
    const root = document.querySelector<HTMLElement>(".chat-thread")!;
    const aside = document.querySelector<HTMLElement>(".chat-items-side")!;
    const main = document.querySelector<HTMLElement>(".chat-thread-main")!;

    document.querySelector<HTMLButtonElement>('button[aria-label="Collapse Discussed"]')!.click();

    await vi.waitFor(() => {
      expect(aside.getBoundingClientRect().width).toBeCloseTo(48, 0);
    });
    expect(main.getBoundingClientRect().width).toBeCloseTo(
      root.getBoundingClientRect().width - 48,
      0,
    );
  });
});

// A bash reply with one 1000-character line, drawn with copyAndHighlight on.
const COPY_LONG_LINE = `echo ${"c".repeat(1000)}`;
const COPY_MESSAGES: ThreadMessageLike[] = [
  { role: "user", content: [{ type: "text", text: "Show the command." }] },
  {
    role: "assistant",
    content: [{ type: "text", text: `Run it:\n\n\`\`\`bash\n${COPY_LONG_LINE}\n\`\`\`` }],
  },
];

/** A thread with copyAndHighlight on and the bash reply. */
function CopyChat({ speakers }: { readonly speakers?: ThreadSpeakers }) {
  const adapter = createChatAdapter({
    endpoint: () => "/api/chat",
    body: (request) => request,
    session: { load: () => null, save: () => {} },
    fetch: (async () => new Response("", { status: 200 })) as unknown as typeof fetch,
  });
  const runtime = useLocalRuntime(adapter, { initialMessages: COPY_MESSAGES });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread speakers={speakers} copyAndHighlight />
    </AssistantRuntimeProvider>
  );
}

describe.each<[string, ThreadSpeakers | undefined]>([
  ["default", undefined],
  ["labelled", { user: "You", assistant: "Agent" }],
])("Thread copyAndHighlight with long lines in the %s layout", (_layout, speakers) => {
  it("scrolls the long line inside the code block and keeps the thread in the column", async () => {
    render(
      <NarrowApp>
        <CopyChat speakers={speakers} />
      </NarrowApp>,
    );
    await vi.waitFor(() => {
      if (document.querySelector(".chat-message pre") === null) throw new Error("No code block yet");
    });
    const container = containerElement();

    const pre = document.querySelector<HTMLElement>(".chat-message pre");
    expect(pre).not.toBeNull();
    expect(pre!.scrollWidth).toBeGreaterThan(pre!.clientWidth);
    expect(["auto", "scroll"]).toContain(getComputedStyle(pre!).overflowX);

    const thread = document.querySelector<HTMLElement>(".chat-thread");
    expect(thread).not.toBeNull();
    expect(thread!.getBoundingClientRect().width).toBeLessThanOrEqual(CONTAINER_WIDTH + 1);
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth + 1);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });
});

// A short exchange, then a reply that starts with a compact marker. The marker is the
// separator of the thread, so its rules must span the message column in both layouts.
const COMPACT_MESSAGES: ThreadMessageLike[] = [
  { role: "user", content: [{ type: "text", text: "Question." }] },
  { role: "assistant", content: [{ type: "text", text: "Answer." }] },
  {
    role: "assistant",
    content: [
      { type: "data", name: "compact", data: { trigger: "auto" } },
      { type: "text", text: "Next reply." },
    ],
  },
];

describe("compact marker layout", () => {
  /** Renders the compact thread and waits for its separator. */
  async function renderCompact(speakers?: ThreadSpeakers): Promise<HTMLElement> {
    render(
      <NarrowApp>
        <Chat speakers={speakers} messages={COMPACT_MESSAGES} />
      </NarrowApp>,
    );
    await vi.waitFor(() => {
      if (document.querySelector('[role="separator"]') === null) throw new Error("No separator yet");
    });
    return document.querySelector<HTMLElement>('[role="separator"]')!;
  }

  /** Asserts the separator spans the thread and both of its rules are visible. */
  function expectFullWidthMarker(separator: HTMLElement): void {
    const thread = document.querySelector<HTMLElement>(".chat-thread")!;
    const threadWidth = thread.getBoundingClientRect().width;
    const separatorWidth = separator.getBoundingClientRect().width;
    expect(separatorWidth, "separator width").toBeGreaterThanOrEqual(0.9 * threadWidth);

    const rules = [...separator.querySelectorAll<HTMLElement>(":scope > span[aria-hidden]")];
    expect(rules).toHaveLength(2);
    for (const rule of rules) {
      expect(rule.getBoundingClientRect().width, "rule width").toBeGreaterThan(20);
    }
  }

  it("draws the separator and both rules across the thread in the labelled layout", async () => {
    const separator = await renderCompact({ user: "You", assistant: "Agent" });
    expectFullWidthMarker(separator);
  });

  it("draws the separator and both rules across the thread in the default layout", async () => {
    const separator = await renderCompact();
    expectFullWidthMarker(separator);
  });
});

// The integrated composer bar must fit a 360px column with every control in it.
describe("Thread integratedComposer bar layout", () => {
  it.each([["a long model name", "claude-sonnet-4-6-with-an-extra-long-suffix-xxxxxxxxxxxxxxxxx"]])(
    "fits the 360px container with attachments and a dialog picker with %s, with no overflow",
    async (_name, model) => {
      const picker: ChatModelPicker = {
        models: [model],
        efforts: ["medium"],
        value: { model, effort: "medium" },
        onChange: () => {},
        mode: "dialog",
      };
      render(
        <NarrowApp>
          <Chat integratedComposer attachments modelPicker={picker} />
        </NarrowApp>,
      );
      await vi.waitFor(() => {
        if (document.querySelector(".chat-composer-bar") === null) {
          throw new Error("No composer bar yet");
        }
      });

      const container = containerElement();
      const containerRect = container.getBoundingClientRect();
      const bar = document.querySelector<HTMLElement>(".chat-composer-bar")!;
      const composer = document.querySelector<HTMLElement>(".chat-composer")!;

      expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth + 1);
      expect(composer.getBoundingClientRect().right).toBeLessThanOrEqual(containerRect.right + 1);
      expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth + 1);
    },
  );
});

// The content measure: a centred reading column inside a full-width scroller.
const MEASURE_CONTAINER_WIDTH = 1400;

// Enough content to overflow the 640px-tall container, so the bottom-scroll assertion has a target.
const MEASURE_MESSAGES: ThreadMessageLike[] = Array.from(
  { length: 16 },
  (_, index): ThreadMessageLike =>
    index % 2 === 0
      ? { role: "user", content: [{ type: "text", text: `Question ${index + 1}.` }] }
      : {
          role: "assistant",
          content: [{ type: "text", text: `Answer ${index + 1}. ${"Some prose. ".repeat(12)}` }],
        },
);

describe("Thread contentMeasure layout", () => {
  it.each<[string, boolean | number, number]>([
    ["true", true, 780],
    ["960", 960, 960],
  ])("centres the thread and the composer at %s px inside the full-width viewport", async (_name, measure, expected) => {
    render(
      <NarrowApp width={MEASURE_CONTAINER_WIDTH}>
        <Chat contentMeasure={measure} messages={MEASURE_MESSAGES} />
      </NarrowApp>,
    );
    const viewport = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>(".chat-viewport");
      if (element === null) throw new Error("No viewport yet");
      if (document.querySelector(".chat-thread-inner") === null) throw new Error("No inner column yet");
      return element;
    });
    await vi.waitFor(() => {
      if (viewport.scrollHeight <= viewport.clientHeight) {
        throw new Error("The thread does not scroll yet");
      }
      if (Math.abs(viewport.scrollTop + viewport.clientHeight - viewport.scrollHeight) > 1) {
        throw new Error("The viewport is not scrolled to the bottom yet");
      }
    });

    const containerRect = containerElement().getBoundingClientRect();
    const viewportRect = viewport.getBoundingClientRect();
    const viewportCenter = viewportRect.left + viewportRect.width / 2;
    const inner = document.querySelector<HTMLElement>(".chat-thread-inner")!;
    const innerRect = inner.getBoundingClientRect();
    const composerColumn = document.querySelector<HTMLElement>(".chat-composer-column")!;

    expect(viewportRect.width).toBeCloseTo(containerRect.width, 0);
    expect(innerRect.width).toBeCloseTo(expected, 0);
    expect(Math.abs(innerRect.left + innerRect.width / 2 - viewportCenter)).toBeLessThanOrEqual(1);

    expect(composerColumn).not.toBeNull();
    const columnRect = composerColumn.getBoundingClientRect();
    expect(columnRect.width).toBeCloseTo(expected, 0);
    expect(Math.abs(columnRect.left + columnRect.width / 2 - viewportCenter)).toBeLessThanOrEqual(1);
  });
});

// Two user messages with a model change between them, at the same time. The second one
// draws the model change line with its time.
const MODEL_CHANGE_TIME = new Date(2020, 2, 4, 4, 30).toISOString();
const MODEL_CHANGE_MESSAGES: ThreadMessageLike[] = [
  {
    role: "user",
    content: [{ type: "text", text: "First." }],
    metadata: { custom: { model: "sonnet", effort: "medium", time: MODEL_CHANGE_TIME } },
  },
  {
    role: "user",
    content: [{ type: "text", text: "Second." }],
    metadata: { custom: { model: "opus", effort: "medium", time: MODEL_CHANGE_TIME } },
  },
];

describe("model change line layout", () => {
  it("keeps the dot and the time on one line in a 680px thread, and wraps the text beside them", async () => {
    const adapter = createChatAdapter({
      endpoint: () => "/api/chat",
      body: (request) => request,
      session: { load: () => null, save: () => {} },
      fetch: (async () => new Response("", { status: 200 })) as unknown as typeof fetch,
    });
    function ModelChangeChat() {
      const runtime = useLocalRuntime(adapter, { initialMessages: MODEL_CHANGE_MESSAGES });
      return (
        <AssistantRuntimeProvider runtime={runtime}>
          <Thread showMessageTime modelChangeLine />
        </AssistantRuntimeProvider>
      );
    }
    render(
      <NarrowApp width={680}>
        <ModelChangeChat />
      </NarrowApp>,
    );
    await vi.waitFor(() => {
      if (document.querySelector(".chat-model-change-line time") === null) {
        throw new Error("No model change line with a time yet");
      }
    });
    const line = document.querySelector<HTMLElement>(".chat-model-change-line")!;
    const time = line.querySelector<HTMLElement>("time")!;
    const dot = time.previousElementSibling as HTMLElement;
    const text = time.nextElementSibling as HTMLElement;

    // One line of the time is its line height. Two lines would double it.
    const timeLineHeight = Number.parseFloat(getComputedStyle(time).lineHeight);
    expect(time.getBoundingClientRect().height, "time height").toBeLessThan(1.5 * timeLineHeight);
    expect(time.scrollWidth, "time is not clipped").toBeLessThanOrEqual(time.clientWidth + 1);
    expect(dot.getBoundingClientRect().width, "dot width").toBeGreaterThanOrEqual(5);

    // The text wraps in its own column, to the right of the time.
    const textLineHeight = Number.parseFloat(getComputedStyle(text).lineHeight);
    expect(text.getBoundingClientRect().height, "text wraps").toBeGreaterThan(1.5 * textLineHeight);
    expect(text.getBoundingClientRect().left, "text beside the time").toBeGreaterThanOrEqual(
      time.getBoundingClientRect().right,
    );
  });
});

// An expandable tool row at 390px: a 200-character command and a 40-line output.
const ROW_COMMAND = `pnpm run lint -- ${"src/module-".repeat(20)}`;
const ROW_OUTPUT = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join("\n");
const ROW_MESSAGES = [
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: "t1",
        toolName: "Bash",
        args: { inputText: ROW_COMMAND },
        result: ROW_OUTPUT,
      },
    ],
  },
] as unknown as ThreadMessageLike[];

describe("Thread expandableTools row layout", () => {
  it("keeps the summary on one line and bounds the output at 220px inside a 390px thread", async () => {
    render(
      <NarrowApp width={390}>
        <Chat messages={ROW_MESSAGES} expandableTools />
      </NarrowApp>,
    );
    await vi.waitFor(() => {
      if (document.querySelector("details.chat-tool-row summary") === null) throw new Error("No tool row yet");
    });

    const row = document.querySelector<HTMLDetailsElement>("details.chat-tool-row")!;
    const summary = row.querySelector<HTMLElement>("summary")!;
    expect(summary.getBoundingClientRect().height).toBeLessThanOrEqual(34);
    const preview = summary.querySelector<HTMLElement>(".truncate")!;
    expect(preview.scrollWidth).toBeGreaterThan(preview.clientWidth);

    summary.click();
    const output = row.querySelector<HTMLElement>("pre[aria-label='Output']")!;
    expect(output.clientHeight).toBe(220);
    expect(output.scrollHeight).toBeGreaterThan(220);

    for (const element of document.querySelectorAll<HTMLElement>('[data-testid="narrow"] *')) {
      expect(element.getBoundingClientRect().width, element.className).toBeLessThanOrEqual(391);
    }
  });
});

// A finished run of 18 tool calls at 390px: one read with a long path and a line range, and
// enough mixed verbs that the count-first header must truncate on one line.
const GROUP_LONG_PATH = `/r/App/${"Folder/".repeat(15)}ModelEffortSheet.swift`;
const GROUP_CALLS = [
  { toolName: "read_file", args: { input: { AbsolutePath: GROUP_LONG_PATH, StartLine: 1, EndLine: 172 } } },
  ...Array.from({ length: 4 }, (_, index) => ({
    toolName: "read_file",
    args: { input: { AbsolutePath: `/a/b/File${index}.swift` } },
  })),
  ...Array.from({ length: 3 }, (_, index) => ({ toolName: "Edit", args: { input: { file_path: `/a/b/E${index}.swift` } } })),
  ...Array.from({ length: 3 }, (_, index) => ({ toolName: "Grep", args: { input: { pattern: `p${index}` } } })),
  ...Array.from({ length: 3 }, (_, index) => ({ toolName: "Bash", args: { inputText: `echo ${index}` } })),
  ...Array.from({ length: 2 }, () => ({ toolName: "WebFetch", args: { input: { url: "https://example.com" } } })),
  ...Array.from({ length: 2 }, () => ({ toolName: "TodoWrite", args: { input: { todos: [] } } })),
];
const GROUP_MESSAGES = [
  {
    role: "assistant",
    content: GROUP_CALLS.map((call, index) => ({
      type: "tool-call",
      toolCallId: `g${index}`,
      toolName: call.toolName,
      args: call.args,
      result: "done",
    })),
  },
] as unknown as ThreadMessageLike[];

describe("Thread groupTools layout", () => {
  it("keeps the header on one line and a ranged row on one line inside a 390px thread", async () => {
    render(
      <NarrowApp width={390}>
        <Chat messages={GROUP_MESSAGES} groupTools expandableTools />
      </NarrowApp>,
    );
    await vi.waitFor(() => {
      if (document.querySelector("details.chat-tool-group summary") === null) {
        throw new Error("No tool group yet");
      }
    });

    const group = document.querySelector<HTMLDetailsElement>("details.chat-tool-group")!;
    const header = group.querySelector<HTMLElement>("summary")!;
    expect(header.getBoundingClientRect().height).toBeLessThanOrEqual(40);
    expect(header.textContent).toBe("18 steps · 5 reads, 3 edits, 3 searches, 3 commands, 2 fetches, 2 others");
    const title = header.querySelector<HTMLElement>(".truncate")!;
    expect(title).not.toBeNull();
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);

    header.click();
    const rows = [...group.querySelectorAll<HTMLDetailsElement>("details.chat-tool-row")];
    const rangedRow = rows.find((row) => row.querySelector("summary")?.textContent?.includes("L1–172"))!;
    expect(rangedRow).toBeDefined();
    const rangedSummary = rangedRow.querySelector<HTMLElement>("summary")!;
    expect(rangedSummary.getBoundingClientRect().height).toBeLessThanOrEqual(34);
    expect(rangedSummary.textContent).toContain("ModelEffortSheet.swift");
    const chip = [...rangedSummary.querySelectorAll<HTMLElement>("span")].find(
      (span) => span.textContent === "L1–172",
    )!;
    expect(chip).toBeDefined();
    const chipRect = chip.getBoundingClientRect();
    expect(chipRect.width).toBeGreaterThan(0);
    expect(chipRect.right).toBeLessThanOrEqual(rangedRow.getBoundingClientRect().right + 1);
    expect(chip.scrollWidth).toBeLessThanOrEqual(chip.clientWidth + 1);

    for (const element of document.querySelectorAll<HTMLElement>('[data-testid="narrow"] *')) {
      expect(element.getBoundingClientRect().width, element.className).toBeLessThanOrEqual(391);
    }
  });
});
