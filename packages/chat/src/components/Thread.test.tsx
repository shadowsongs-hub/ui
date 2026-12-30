// @vitest-environment jsdom
import {
  useEffect,
  useRef,
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  makeAssistantToolUI,
  useAui,
  useLocalRuntime,
  type ThreadMessageLike,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createChatAdapter, transcriptToThreadMessages } from "./chat-run";
import { createImageAttachmentAdapter, MAX_ATTACHMENT_BYTES } from "../lib/attachments";
import {
  ActionCard,
  INLINE_CODE_WRAP_CLASS_NAME,
  PendingButton,
  RemoteTurnNotice,
  Thread,
  ToolLine,
  formatChatTotal,
  useThreadComposerInput,
  type ChatHarnessGroup,
  type ChatModelChoice,
  type ChatModelPicker,
  type MessageSlotProps,
} from "./Thread";
import { todoWriteItems, type ToolItemsPanelConfig } from "./ToolItemsPanel";
import { CONTEXT_KIND, formatMessageTime, formatFullMessageTime } from "../lib/message-meta";
import type { ChatMessageQueue } from "../lib/message-queue";

/** A fake fetch that answers every POST with the given NDJSON events. */
function scriptedFetch(events: object[]): typeof fetch {
  const body = events.map((event) => `${JSON.stringify(event)}\n`).join("");
  return (async () =>
    new Response(new TextEncoder().encode(body), { status: 200 })) as unknown as typeof fetch;
}

/**
 * A fake fetch whose reply stays open after its events, as a turn still running does. It ends
 * only when the request is aborted, which is what Stop does.
 */
function hangingFetch(events: object[]): typeof fetch {
  const body = events.map((event) => `${JSON.stringify(event)}\n`).join("");
  return (async (_url: string, init?: RequestInit) => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        init?.signal?.addEventListener("abort", () =>
          controller.error(new DOMException("Aborted", "AbortError")),
        );
      },
    });
    return new Response(stream, { status: 200 });
  }) as unknown as typeof fetch;
}

type ChatProps = {
  readonly events: object[];
  /** The thread's messages before any send, for example a context row. */
  readonly initialMessages?: ThreadMessageLike[];
  /** When true the reply stays open, so the run is still running. */
  readonly hang?: boolean;
  /** When true the runtime gets the image attachment adapter. */
  readonly withAttachmentAdapter?: boolean;
  /** Tool-UI registrations mounted inside the runtime provider. */
  readonly toolUIs?: ReactNode;
} & ComponentProps<typeof Thread>;

/** A chat with the scripted events. The other props go to the Thread. */
function Chat({
  events,
  initialMessages,
  hang = false,
  withAttachmentAdapter = false,
  toolUIs,
  ...thread
}: ChatProps) {
  const adapter = createChatAdapter({
    endpoint: () => "/api/chat",
    body: (request) => request,
    session: { load: () => null, save: () => {} },
    fetch: hang ? hangingFetch(events) : scriptedFetch(events),
  });
  const runtime = useLocalRuntime(adapter, {
    initialMessages,
    ...(withAttachmentAdapter
      ? { adapters: { attachments: createImageAttachmentAdapter() } }
      : {}),
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {toolUIs}
      <Thread {...thread} />
    </AssistantRuntimeProvider>
  );
}

/** A slot component that shows its own label and the role and id of the message it gets. */
function labelled(label: string) {
  return function Slot({ message }: MessageSlotProps) {
    return (
      <p data-testid={label}>
        {label} {message.role} {message.id}
      </p>
    );
  };
}

const UserHeader = labelled("user-header");
const UserFooter = labelled("user-footer");
const AssistantHeader = labelled("assistant-header");
const AssistantFooter = labelled("assistant-footer");

/** A remark plugin that renames the text MARK to PLUGGED in every text node. */
function plugMark() {
  return (tree: TextNode) => {
    replaceMark(tree);
  };
}

interface TextNode {
  readonly type: string;
  value?: string;
  readonly children?: TextNode[];
}

function replaceMark(node: TextNode): void {
  if (node.type === "text" && node.value !== undefined) {
    node.value = node.value.replaceAll("MARK", "PLUGGED");
  }
  node.children?.forEach(replaceMark);
}

const MARKDOWN_OVERRIDES = {
  strong: ({ children }: { readonly children?: ReactNode }) => (
    <mark data-testid="custom-strong">{children}</mark>
  ),
};

/** The window after a run flips in which Send and Stop clicks are ignored (design D9). */
const GUARD_MS = 500;

/** Moves the clock forward by `ms` from the time the run flipped. */
function moveClockPast(ms: number) {
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + ms);
}

/** Sends one message through the composer. */
function send(text = "Read my note") {
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Thread", () => {
  it("sends a message and shows the user bubble, the reply and a done tool line", async () => {
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Read", path: "notes/a.md" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "text", text: "Here is the **reply**." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
      />,
    );

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Read my note")).toBeTruthy();
    expect(await screen.findByText("reply", { selector: "strong" })).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector('.chat-tool[data-status="done"]')?.textContent).toContain(
        "Read · notes/a.md",
      ),
    );
  });

  it.each([
    ["UserMessageHeader", { UserMessageHeader: UserHeader }, "user-header"],
    ["UserMessageFooter", { UserMessageFooter: UserFooter }, "user-footer"],
    ["AssistantMessageHeader", { AssistantMessageHeader: AssistantHeader }, "assistant-header"],
    ["AssistantMessageFooter", { AssistantMessageFooter: AssistantFooter }, "assistant-footer"],
  ])("renders the %s slot with its message when given", async (_name, slot, testId) => {
    render(
      <Chat
        events={[
          { type: "text", text: "Reply." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
        {...slot}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    const shown = screen.getAllByTestId(testId);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.textContent).toContain(testId.startsWith("user") ? "user" : "assistant");
  });

  it("renders the user and assistant slots around their messages, and one of each", async () => {
    render(
      <Chat
        events={[
          { type: "text", text: "Reply." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
        UserMessageHeader={UserHeader}
        UserMessageFooter={UserFooter}
        AssistantMessageHeader={AssistantHeader}
        AssistantMessageFooter={AssistantFooter}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    expect(screen.getAllByTestId("user-header")).toHaveLength(1);
    expect(screen.getAllByTestId("user-footer")).toHaveLength(1);
    expect(screen.getAllByTestId("assistant-header")).toHaveLength(1);
    expect(screen.getAllByTestId("assistant-footer")).toHaveLength(1);
    const userRow = screen.getByText("Read my note").closest(".chat-message");
    expect(userRow?.querySelector('[data-testid="user-header"]')).not.toBeNull();
    expect(userRow?.querySelector('[data-testid="user-footer"]')).not.toBeNull();
    const assistantRow = document.querySelector(".chat-message-assistant");
    expect(assistantRow?.firstElementChild?.getAttribute("data-testid")).toBe("assistant-header");
    expect(assistantRow?.lastElementChild?.getAttribute("data-testid")).toBe("assistant-footer");
  });

  it("renders no message slot by default", async () => {
    render(
      <Chat
        events={[
          { type: "text", text: "Reply." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    for (const testId of ["user-header", "user-footer", "assistant-header", "assistant-footer"]) {
      expect(screen.queryByTestId(testId)).toBeNull();
    }
  });

  it("renders composerHeader inside the composer when given, and nothing by default", () => {
    const { unmount } = render(
      <Chat events={[]} composerHeader={<span data-testid="chip">Notes</span>} />,
    );
    expect(document.querySelector(".chat-composer")?.contains(screen.getByTestId("chip"))).toBe(
      true,
    );
    unmount();

    render(<Chat events={[]} />);
    expect(screen.queryByTestId("chip")).toBeNull();
  });

  it("replaces the input with the input override and still sends", async () => {
    render(
      <Chat
        events={[
          { type: "text", text: "Reply." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
        input={<ComposerPrimitive.Input aria-label="Custom input" />}
      />,
    );

    expect(screen.queryByLabelText("Message")).toBeNull();
    fireEvent.change(screen.getByLabelText("Custom input"), {
      target: { value: "Read my note" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Read my note")).toBeTruthy();
  });

  it("keeps GFM by default and runs the remark plugins when given", async () => {
    const events = [
      { type: "text", text: "Result: MARK ~~gone~~" },
      { type: "done", sessionId: "s-1", result: "", isError: false },
    ];
    const { unmount } = render(<Chat events={events} />);
    send();
    expect(await screen.findByText("gone", { selector: "del" })).toBeTruthy();
    unmount();

    render(<Chat events={events} remarkPlugins={[plugMark]} />);
    send();
    expect(await screen.findByText("Result: PLUGGED", { exact: false })).toBeTruthy();
  });

  it("applies markdownComponents over the defaults and keeps the code block", async () => {
    render(
      <Chat
        events={[
          { type: "text", text: "A **reply**.\n\n```ts\nconst x = 1;\n```\n" },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
        markdownComponents={MARKDOWN_OVERRIDES}
      />,
    );

    send();

    expect(await screen.findByTestId("custom-strong")).toBeTruthy();
    expect(screen.getByTestId("custom-strong").textContent).toBe("reply");
    expect(await screen.findByText("ts")).toBeTruthy();
  });

  it("shows a skeleton and disables the composer while restoring", () => {
    render(<Chat events={[]} restoring />);

    expect(screen.getByRole("status", { name: "Loading the chat" })).toBeTruthy();
    // The composer is disabled by its fieldset, so only :disabled sees it.
    expect(screen.getByLabelText("Message").matches(":disabled")).toBe(true);
  });

  it("renders threadHeader at the top of the viewport, before the empty state", () => {
    render(
      <Chat events={[]} threadHeader={<p data-testid="thread-header">Started on X</p>} />,
    );

    const header = screen.getByTestId("thread-header");
    const emptyEl = screen.getByText("Send a message to start.");
    expect(header.compareDocumentPosition(emptyEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(header.parentElement).toBe(document.querySelector(".chat-viewport"));
  });

  it("keeps threadHeader before the messages", async () => {
    render(
      <Chat
        events={[
          { type: "text", text: "Reply." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
        threadHeader={<p data-testid="thread-header">Started on X</p>}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    const header = screen.getByTestId("thread-header");
    const userText = screen.getByText("Read my note");
    expect(header.compareDocumentPosition(userText) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not render threadHeader while restoring", () => {
    render(
      <Chat events={[]} restoring threadHeader={<p data-testid="thread-header">Started on X</p>} />,
    );

    expect(screen.queryByTestId("thread-header")).toBeNull();
    expect(screen.getByRole("status", { name: "Loading the chat" })).toBeTruthy();
  });

  it("renders no thread header by default", () => {
    render(<Chat events={[]} />);

    expect(screen.queryByTestId("thread-header")).toBeNull();
    const firstChild = document.querySelector(".chat-viewport")?.firstElementChild;
    expect(firstChild?.textContent).toContain("Send a message to start.");
  });

  it.each([
    [3, "Waiting for a free slot (2 ahead)"],
    [1, "Waiting for a free slot"],
  ])("shows the wait line for queued position %i", (position, text) => {
    render(<Chat events={[]} queuedPosition={position} />);
    expect(screen.getByRole("status").textContent).toBe(text);
  });

  it("shows no wait line by default", () => {
    render(<Chat events={[]} />);
    expect(screen.queryByText(/Waiting for a free slot/)).toBeNull();
  });

  it("uses the default markdown class by default", async () => {
    render(
      <Chat
        events={[
          { type: "text", text: "Reply." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    const root = document.querySelector(".chat-markdown");
    expect(new Set(root?.classList)).toEqual(
      new Set(["prose", "prose-sm", "dark:prose-invert", "chat-markdown", "max-w-none"]),
    );
  });

  it.each([
    ["the default markdown class", undefined],
    ["markdownClassName", "markdown prose prose-zinc prose-sm chat-markdown max-w-none"],
  ])("wraps inline code but not fenced code with %s", async (_name, markdownClassName) => {
    const token = "x".repeat(200);
    render(
      <Chat
        events={[
          { type: "text", text: `Path \`${token}\`.\n\n\`\`\`\nfenced\n\`\`\`\n` },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
        markdownClassName={markdownClassName}
      />,
    );

    send();

    const inline = await screen.findByText(token);
    expect(inline.tagName).toBe("CODE");
    expect(inline.closest("pre")).toBeNull();
    // jsdom has no layout, so check the rule is on an element the markdown class cannot replace.
    // The app's own e2e test measures that the token stays inside the pane.
    const message = inline.closest(".chat-message-assistant");
    expect(message?.classList.contains(INLINE_CODE_WRAP_CLASS_NAME)).toBe(true);
    expect(INLINE_CODE_WRAP_CLASS_NAME).toContain(":not(pre)>code");
    expect(screen.getByText("fenced").closest("pre")).not.toBeNull();
  });

  it("replaces the markdown class with markdownClassName", async () => {
    render(
      <Chat
        events={[
          { type: "text", text: "Reply." },
          { type: "done", sessionId: "s-1", result: "", isError: false },
        ]}
        markdownClassName="markdown prose prose-zinc prose-sm chat-markdown max-w-none"
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    const root = document.querySelector(".chat-markdown");
    expect(new Set(root?.classList)).toEqual(
      new Set(["markdown", "prose", "prose-zinc", "prose-sm", "chat-markdown", "max-w-none"]),
    );
    expect(root?.classList.contains("dark:prose-invert")).toBe(false);
  });
});

const DONE = { type: "done", sessionId: "s-1", result: "", isError: false };
const TIME = "2020-03-04T10:20:00.000Z";

/** A user message as a stored row: the text, and its metadata. */
function userRow(text: string, custom: Record<string, unknown> = {}): ThreadMessageLike {
  return { role: "user", content: [{ type: "text", text }], metadata: { custom } };
}

describe("Thread with the new props unset", () => {
  it("keeps the default DOM: no time, no label, icon Send and Stop, the input label and the tool line", async () => {
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Read", path: "notes/a.md" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "text", text: "Reply." },
          DONE,
        ]}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    expect(document.querySelector("time")).toBeNull();
    expect(document.querySelector("label")).toBeNull();
    expect(document.querySelector(".chat-message-card")).toBeNull();
    expect(screen.getByLabelText("Message")).toBeTruthy();
    const sendButton = screen.getByRole("button", { name: "Send" });
    expect(sendButton.querySelector("svg")).not.toBeNull();
    expect(sendButton.textContent).toBe("");
    expect(document.querySelector(".chat-composer-hint")?.textContent).toBe(
      "Shift+Enter to send. Enter adds a new line.",
    );
    const root = document.querySelector(".chat-thread");
    for (const name of ["h-full", "max-h-dvh", "min-h-0", "flex-1"]) {
      expect(root?.classList.contains(name), name).toBe(true);
    }
    expect(document.querySelector('.chat-tool[data-status="done"]')?.textContent).toContain(
      "Read · notes/a.md",
    );
  });

  it("drops the composer for readOnly and still renders the messages", () => {
    render(<Chat events={[]} readOnly initialMessages={[userRow("Earlier question")]} />);

    expect(screen.getByText("Earlier question")).toBeTruthy();
    expect(document.querySelector(".chat-composer")).toBeNull();
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("disables the composer for disabled, with no skeleton", () => {
    render(<Chat events={[]} disabled />);

    expect(screen.getByLabelText("Message").matches(":disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Send" }).matches(":disabled")).toBe(true);
    expect(screen.queryByRole("status", { name: "Loading the chat" })).toBeNull();
  });

  it("calls onStop when Stop is pressed during a run", async () => {
    const onStop = vi.fn();
    render(<Chat events={[{ type: "text", text: "Partial" }]} hang onStop={onStop} />);

    send();
    const stopButton = await screen.findByRole("button", { name: "Stop" });
    moveClockPast(GUARD_MS);

    fireEvent.click(stopButton);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("renders a tool by name with toolsByName and leaves the other tools on the default line", async () => {
    function CustomRead({ toolName }: ToolCallMessagePartProps) {
      return <p data-testid="custom-read">Custom {toolName}</p>;
    }
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Read", path: "a.md" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "tool", id: "t2", name: "Edit", path: "b.md" },
          { type: "tool_result", id: "t2", isError: false },
          { type: "text", text: "Reply." },
          DONE,
        ]}
        toolsByName={{ Read: CustomRead }}
      />,
    );

    send();

    expect(await screen.findByTestId("custom-read")).toBeTruthy();
    expect(screen.getByTestId("custom-read").textContent).toBe("Custom Read");
    expect(document.querySelector('.chat-tool[data-status="done"]')?.textContent).toContain(
      "Edit · b.md",
    );
    expect(document.querySelectorAll(".chat-tool")).toHaveLength(1);
  });

  it("draws a by-name tool mapped to undefined on the default line", async () => {
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Read", path: "a.md" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "text", text: "Reply." },
          DONE,
        ]}
        toolsByName={{ Read: undefined }}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    expect(document.querySelector('.chat-tool[data-status="done"]')?.textContent).toContain(
      "Read · a.md",
    );
  });

  it("renders footer after the last message, and not while restoring", async () => {
    const footer = <p data-testid="footer">Footer</p>;
    const { unmount } = render(
      <Chat events={[{ type: "text", text: "Reply." }, DONE]} footer={footer} />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    const reply = screen.getByText("Reply.");
    expect(reply.compareDocumentPosition(screen.getByTestId("footer")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("footer").parentElement).toBe(document.querySelector(".chat-viewport"));
    unmount();

    render(<Chat events={[]} restoring footer={footer} />);
    expect(screen.queryByTestId("footer")).toBeNull();
  });

  it("shows composerLabel above the input and names the input with it", () => {
    render(<Chat events={[]} composerLabel="Ask" />);

    const label = screen.getByText("Ask", { selector: "label" });
    expect(label.closest(".chat-composer")).not.toBeNull();
    expect(screen.getByLabelText("Ask").tagName).toBe("TEXTAREA");
    expect(screen.queryByLabelText("Message")).toBeNull();
  });

  it("renders a context row as a closed details with each text part and a divider, and no bubble", () => {
    render(
      <Chat
        events={[]}
        initialMessages={[userRow("Note A", { kind: CONTEXT_KIND })]}
        UserMessageHeader={UserHeader}
        UserMessageFooter={UserFooter}
      />,
    );

    const details = document.querySelector("details");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toBe("Context sent to agent");
    expect(details?.textContent).toContain("Note A");
    expect(document.querySelector(".chat-message-user")).toBeNull();
    expect(screen.queryByTestId("user-header")).toBeNull();
    expect(screen.queryByTestId("user-footer")).toBeNull();
  });

  it("renders each text part of a context row with a divider between them", () => {
    render(
      <Chat
        events={[]}
        initialMessages={[
          {
            role: "user",
            content: [
              { type: "text", text: "Part one" },
              { type: "text", text: "Part two" },
            ],
            metadata: { custom: { kind: CONTEXT_KIND } },
          },
        ]}
      />,
    );

    const details = document.querySelector("details");
    expect(details?.querySelectorAll("hr")).toHaveLength(1);
    expect(details?.textContent).toContain("Part one");
    expect(details?.textContent).toContain("Part two");
  });

  it("shows the time of a message with its full time as title when showMessageTime is on", () => {
    render(
      <Chat events={[]} showMessageTime initialMessages={[userRow("Question", { time: TIME })]} />,
    );

    const time = document.querySelector("time");
    expect(time?.getAttribute("datetime")).toBe(TIME);
    expect(time?.getAttribute("title")).toBe(formatFullMessageTime(new Date(TIME)));
    expect(time?.textContent).toBe(formatMessageTime(new Date(TIME), new Date()));
  });

  it("shows no time for a null custom time, and none for a running reply", async () => {
    const { unmount } = render(
      <Chat events={[]} showMessageTime initialMessages={[userRow("Question", { time: null })]} />,
    );
    expect(document.querySelector("time")).toBeNull();
    unmount();

    render(<Chat events={[{ type: "text", text: "Partial" }]} hang showMessageTime />);
    send();
    expect(await screen.findByText("Partial")).toBeTruthy();
    expect(document.querySelector(".chat-message-assistant time")).toBeNull();
  });

  it("shows no time by default, even when the message has one", () => {
    render(<Chat events={[]} initialMessages={[userRow("Question", { time: TIME })]} />);
    expect(document.querySelector("time")).toBeNull();
  });
});

describe("Thread labelled layout (speakers)", () => {
  const speakers = { user: "you", assistant: "agent" } as const;

  it("names each message's speaker in its header", async () => {
    render(
      <Chat
        events={[{ type: "text", text: "Reply." }, DONE]}
        speakers={speakers}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    expect(document.querySelector(".chat-message-user")?.textContent).toContain("you");
    expect(document.querySelector(".chat-message-card")?.textContent).toContain("agent");
  });

  it("shows agent · replying and the Still writing status while the reply runs", async () => {
    render(<Chat events={[{ type: "text", text: "Partial" }]} hang speakers={speakers} />);

    send();

    expect(await screen.findByText("Partial")).toBeTruthy();
    expect(document.querySelector(".chat-message-card")?.textContent).toContain("agent · replying");
    expect(screen.getByRole("status", { name: "Still writing" })).toBeTruthy();
  });

  it("shows the time in the header only with showMessageTime", () => {
    const { unmount } = render(
      <Chat events={[]} speakers={speakers} initialMessages={[userRow("Question", { time: TIME })]} />,
    );
    expect(document.querySelector(".chat-message-user time")).toBeNull();
    expect(document.querySelector(".chat-message-user")?.textContent).not.toContain(" · ");
    unmount();

    render(
      <Chat
        events={[]}
        speakers={speakers}
        showMessageTime
        initialMessages={[userRow("Question", { time: TIME })]}
      />,
    );
    expect(document.querySelector(".chat-message-user")?.textContent).toContain(
      `you · ${formatMessageTime(new Date(TIME), new Date())}`,
    );
  });

  it("draws a by-name tool outside the card and a fallback tool inside it", async () => {
    function CustomRead({ toolName }: ToolCallMessagePartProps) {
      return <p data-testid="custom-read">Custom {toolName}</p>;
    }
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Read" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "tool", id: "t2", name: "Edit", path: "b.md" },
          { type: "tool_result", id: "t2", isError: false },
          { type: "text", text: "Reply." },
          DONE,
        ]}
        speakers={speakers}
        toolsByName={{ Read: CustomRead }}
      />,
    );

    send();

    const custom = await screen.findByTestId("custom-read");
    expect(custom.closest(".chat-message-card")).toBeNull();
    expect(custom.closest(".chat-message-assistant")).not.toBeNull();
    expect(document.querySelector(".chat-message-card .chat-tool")?.textContent).toContain("Edit");
  });

  it("draws a by-name tool mapped to undefined as the default line inside the card", async () => {
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Read", path: "a.md" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "text", text: "Reply." },
          DONE,
        ]}
        speakers={speakers}
        toolsByName={{ Read: undefined }}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    const line = document.querySelector(".chat-message-card .chat-tool");
    expect(line?.textContent).toContain("Read · a.md");
    expect(document.querySelectorAll(".chat-tool")).toHaveLength(1);
  });

  it("uses text Send and Stop buttons", async () => {
    const { unmount } = render(<Chat events={[]} speakers={speakers} />);
    expect(screen.getByRole("button", { name: "Send" }).textContent).toBe("Send");
    unmount();

    render(<Chat events={[{ type: "text", text: "Partial" }]} hang speakers={speakers} />);
    send();
    expect(
      (await screen.findByRole("button", { name: "Stop" })).textContent,
    ).toBe("Stop");
  });

  it("renders the four message slots in the labelled layout, one of each, in order", async () => {
    render(
      <Chat
        events={[{ type: "text", text: "Reply." }, DONE]}
        speakers={speakers}
        UserMessageHeader={UserHeader}
        UserMessageFooter={UserFooter}
        AssistantMessageHeader={AssistantHeader}
        AssistantMessageFooter={AssistantFooter}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    for (const testId of ["user-header", "user-footer", "assistant-header", "assistant-footer"]) {
      expect(screen.getAllByTestId(testId)).toHaveLength(1);
    }
    const userRoot = screen.getByText("Read my note").closest(".chat-message");
    expect(userRoot?.firstElementChild?.getAttribute("data-testid")).toBe("user-header");
    expect(userRoot?.lastElementChild?.getAttribute("data-testid")).toBe("user-footer");
    const assistantRoot = document.querySelector(".chat-message-assistant");
    expect(assistantRoot?.firstElementChild?.getAttribute("data-testid")).toBe("assistant-header");
    expect(assistantRoot?.lastElementChild?.getAttribute("data-testid")).toBe("assistant-footer");
  });

  it("puts the inline-code wrap class on the card", async () => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} speakers={speakers} />);

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    expect(document.querySelector(".chat-message-card")?.classList.contains(INLINE_CODE_WRAP_CLASS_NAME)).toBe(true);
  });

  it("renders a context row the same way in the labelled layout", () => {
    render(
      <Chat
        events={[]}
        speakers={speakers}
        initialMessages={[userRow("Note A", { kind: CONTEXT_KIND })]}
      />,
    );

    expect(document.querySelector("details")?.textContent).toContain("Note A");
    expect(document.querySelector(".chat-message-user")).toBeNull();
  });
});

const RegisteredTool = makeAssistantToolUI({
  toolName: "Registered",
  render: () => <p data-testid="registered">Registered</p>,
});

const REGISTERED_REPLY: ThreadMessageLike[] = [
  {
    role: "assistant",
    content: [
      { type: "tool-call", toolCallId: "r1", toolName: "Read", args: { path: "a.md" }, result: "done" },
      { type: "tool-call", toolCallId: "r2", toolName: "Registered", args: {}, result: "done" },
      { type: "tool-call", toolCallId: "r3", toolName: "Bash", args: { inputText: "ls" }, result: "done" },
    ],
  },
];

describe("Thread toolsInCard", () => {
  it.each([
    { groupTools: false, withByName: false },
    { groupTools: true, withByName: false },
    { groupTools: false, withByName: true },
  ])(
    "draws a registered tool UI once inside the card (groupTools $groupTools, toolsByName $withByName)",
    ({ groupTools, withByName }) => {
      function ByNameRegistered() {
        return <p data-testid="by-name-registered">By-name</p>;
      }
      render(
        <Chat
          events={[]}
          speakers={{ user: "You", assistant: "Agent" }}
          groupTools={groupTools}
          toolUIs={<RegisteredTool />}
          toolsByName={withByName ? { Registered: ByNameRegistered } : undefined}
          initialMessages={REGISTERED_REPLY}
        />,
      );

      const registered = screen.getByTestId("registered");
      expect(registered.closest(".chat-message-card")).not.toBeNull();
      expect(registered.closest(".chat-tool-group")).toBeNull();
      expect(screen.queryByTestId("by-name-registered")).toBeNull();
    },
  );

  it("draws nothing below the card for a tool name that is an Object.prototype member", () => {
    function OtherTool() {
      return <p data-testid="other-tool">Other</p>;
    }
    render(
      <Chat
        events={[]}
        speakers={{ user: "You", assistant: "Agent" }}
        toolsByName={{ Other: OtherTool }}
        initialMessages={[
          {
            role: "assistant",
            content: [
              { type: "tool-call", toolCallId: "p1", toolName: "toString", args: {}, result: "done" },
            ],
          },
        ]}
      />,
    );

    expect(document.body.textContent).not.toContain("[object Undefined]");
  });

  it.each([
    { layout: "labelled", speakers: { user: "you", assistant: "agent" }, inCard: true },
    { layout: "plain", speakers: undefined, inCard: false },
  ])("draws a listed by-name tool inside the reply in the $layout layout", async ({ speakers, inCard }) => {
    function CustomRead({ toolName }: ToolCallMessagePartProps) {
      return <p data-testid="custom-read">Custom {toolName}</p>;
    }
    function OtherCard({ toolName }: ToolCallMessagePartProps) {
      return <p data-testid="other-card">Other {toolName}</p>;
    }
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Read" },
          { type: "tool_result", id: "t1", isError: false },
          { type: "tool", id: "t2", name: "Edit" },
          { type: "tool_result", id: "t2", isError: false },
          { type: "text", text: "Reply." },
          DONE,
        ]}
        speakers={speakers}
        toolsByName={{ Read: CustomRead, Edit: OtherCard }}
        toolsInCard={["Read"]}
      />,
    );

    send();

    expect(await screen.findByText("Reply.")).toBeTruthy();
    const custom = screen.getAllByTestId("custom-read");
    expect(custom).toHaveLength(1);
    expect(custom[0].closest(".chat-message-assistant")).not.toBeNull();
    expect(custom[0].closest(".chat-message-card") !== null).toBe(inCard);
    expect(screen.getByTestId("other-card").closest(".chat-message-card")).toBeNull();
    expect(screen.getByTestId("other-card").closest(".chat-message-assistant")).not.toBeNull();
  });
});

describe("Thread startingTurn", () => {
  const speakers = { user: "you", assistant: "agent" } as const;

  it("shows the empty text and no starting row by default", () => {
    render(<Chat events={[]} />);

    expect(screen.getByText("Send a message to start.")).toBeTruthy();
    expect(document.querySelector(".chat-message-starting")).toBeNull();
  });

  it("shows one Thinking row and no empty text when no event has arrived", () => {
    render(<Chat events={[]} startingTurn />);

    const rows = document.querySelectorAll(".chat-message-starting");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain("Thinking…");
    expect(screen.queryByText("Send a message to start.")).toBeNull();
  });

  it("shows agent · replying and the Still writing status in the labelled layout", () => {
    render(<Chat events={[]} startingTurn speakers={speakers} />);

    expect(document.querySelectorAll(".chat-message-starting")).toHaveLength(1);
    expect(document.querySelector(".chat-message-card")?.textContent).toContain("agent · replying");
    expect(screen.getByRole("status", { name: "Still writing" })).toBeTruthy();
  });

  it("draws the starting row after the last finished message", () => {
    render(
      <Chat
        events={[]}
        startingTurn
        initialMessages={[
          userRow("Question"),
          { role: "assistant", content: [{ type: "text", text: "Earlier answer." }] },
        ]}
      />,
    );

    const row = document.querySelector(".chat-message-starting");
    const earlier = screen.getByText("Earlier answer.");
    expect(earlier.compareDocumentPosition(row as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("gives the starting row no message slot", () => {
    render(
      <Chat
        events={[]}
        startingTurn
        AssistantMessageHeader={AssistantHeader}
        AssistantMessageFooter={AssistantFooter}
      />,
    );

    expect(document.querySelectorAll(".chat-message-starting")).toHaveLength(1);
    expect(screen.queryByTestId("assistant-header")).toBeNull();
    expect(screen.queryByTestId("assistant-footer")).toBeNull();
  });

  it("removes the row and leaves no assistant message when startingTurn turns off", () => {
    const { rerender } = render(<Chat events={[]} startingTurn />);
    expect(document.querySelectorAll(".chat-message-starting")).toHaveLength(1);

    rerender(<Chat events={[]} startingTurn={false} />);

    expect(document.querySelector(".chat-message-starting")).toBeNull();
    expect(document.querySelector(".chat-message-assistant")).toBeNull();
    expect(screen.getByText("Send a message to start.")).toBeTruthy();
  });

  it("keeps the message count when startingTurn turns off after prior messages", () => {
    const { rerender } = render(
      <Chat events={[]} startingTurn initialMessages={[userRow("Question")]} />,
    );
    const before = document.querySelectorAll(".chat-message").length;

    rerender(<Chat events={[]} startingTurn={false} initialMessages={[userRow("Question")]} />);

    expect(document.querySelectorAll(".chat-message")).toHaveLength(before - 1);
    expect(document.querySelector(".chat-message-starting")).toBeNull();
  });

  it("shows one running row while a composer send hangs, and no starting row", async () => {
    render(<Chat events={[]} hang startingTurn />);

    send();

    await waitFor(() => expect(document.querySelectorAll(".chat-message-assistant")).toHaveLength(1));
    expect(document.querySelector(".chat-thinking")).not.toBeNull();
    expect(document.querySelector(".chat-message-starting")).toBeNull();
  });

  it("streams the reply into the real running message, with no starting row", async () => {
    render(<Chat events={[{ type: "text", text: "Partial" }]} hang startingTurn />);

    send();

    expect(await screen.findByText("Partial")).toBeTruthy();
    expect(screen.getByText("Partial").closest(".chat-message-assistant")).not.toBeNull();
    expect(document.querySelectorAll(".chat-message-assistant")).toHaveLength(1);
    expect(document.querySelector(".chat-message-starting")).toBeNull();
  });

  it("shows one agent · replying header in the labelled layout while a send hangs", async () => {
    render(
      <Chat events={[{ type: "text", text: "Partial" }]} hang startingTurn speakers={speakers} />,
    );

    send();

    expect(await screen.findByText("Partial")).toBeTruthy();
    expect(document.querySelectorAll(".chat-message-card")).toHaveLength(1);
    expect(document.querySelector(".chat-message-card")?.textContent).toContain("agent · replying");
    expect(document.querySelector(".chat-message-starting")).toBeNull();
  });

  it("shows the skeleton and no starting row while restoring", () => {
    render(<Chat events={[]} restoring startingTurn />);

    expect(screen.getByRole("status", { name: "Loading the chat" })).toBeTruthy();
    expect(document.querySelector(".chat-message-starting")).toBeNull();
  });
});

describe("ActionCard", () => {
  it("shows the pending label with Apply and Deny, and no Undo", () => {
    render(
      <ActionCard
        title="Rename"
        state="pending"
        onApply={async () => {}}
        onDeny={async () => {}}
        onUndo={async () => {}}
      />,
    );
    expect(screen.getByText("Waiting for your decision")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Deny" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("shows the applied label with Undo only", () => {
    render(
      <ActionCard title="Rename" state="applied" onApply={async () => {}} onUndo={async () => {}} />,
    );
    expect(screen.getByText("Applied")).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("shows the denied label and no buttons", () => {
    render(<ActionCard title="Rename" state="denied" onApply={async () => {}} onDeny={async () => {}} />);
    expect(screen.getByText("Denied")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("shows the refusal reason and no buttons", () => {
    render(<ActionCard title="Rename" state="refused" reason="Locked" onApply={async () => {}} />);
    expect(screen.getByText("Refused: Locked")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("disables every button and shows the pending label while Apply runs", () => {
    const apply = pendingAction();
    render(
      <ActionCard title="Rename" state="pending" onApply={() => apply.promise} onDeny={async () => {}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    const running = screen.getByRole("button", { name: "Applying…" });
    expect(running.hasAttribute("disabled")).toBe(true);
    expect(running.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("button", { name: "Deny" }).hasAttribute("disabled")).toBe(true);
    apply.resolve();
  });

  it("keeps the buttons disabled after Apply resolves until the state changes", async () => {
    const apply = pendingAction();
    const { rerender } = render(
      <ActionCard
        title="Rename"
        state="pending"
        onApply={() => apply.promise}
        onDeny={async () => {}}
        onUndo={async () => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    apply.resolve();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(true),
    );
    expect(screen.getByRole("button", { name: "Deny" }).hasAttribute("disabled")).toBe(true);

    rerender(<ActionCard title="Rename" state="applied" onApply={async () => {}} onUndo={async () => {}} />);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
  });

  it("shows the reason of a rejected Apply, keeps the state and enables the buttons", async () => {
    render(
      <ActionCard
        title="Rename"
        state="pending"
        onApply={() => Promise.reject(new Error("Conflict"))}
        onDeny={async () => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Conflict");
    expect(screen.getByText("Waiting for your decision")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Deny" }).hasAttribute("disabled")).toBe(false);
  });

  it("clears a rejected Apply's reason when Deny starts", async () => {
    render(
      <ActionCard
        title="Rename"
        state="pending"
        onApply={() => Promise.reject(new Error("Conflict"))}
        onDeny={async () => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Conflict");

    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("Waiting for your decision")).toBeTruthy();
  });

  it("clears a rejected Apply's reason when the state changes", async () => {
    const { rerender } = render(
      <ActionCard
        title="Rename"
        state="pending"
        onApply={() => Promise.reject(new Error("Conflict"))}
        onDeny={async () => {}}
        onUndo={async () => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Conflict");

    rerender(
      <ActionCard
        title="Rename"
        state="applied"
        onApply={() => Promise.reject(new Error("Conflict"))}
        onDeny={async () => {}}
        onUndo={async () => {}}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("replaces the button text with labels", () => {
    render(<ActionCard title="Rename" state="pending" onApply={async () => {}} labels={{ apply: "Go" }} />);
    expect(screen.getByRole("button", { name: "Go" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });

  it("renders inside the thread when a tool view by name returns it", async () => {
    function ProposeCard() {
      return <ActionCard title="Rename note" state="pending" onApply={async () => {}} />;
    }
    render(
      <Chat
        events={[{ type: "tool", id: "t1", name: "Propose", path: "a.md" }, DONE]}
        toolsByName={{ Propose: ProposeCard }}
      />,
    );
    send();
    expect(await screen.findByText("Rename note")).toBeTruthy();
    expect(document.querySelector(".chat-action-card")).not.toBeNull();
  });
});

describe("ActionCard decision props", () => {
  it("renders a today-shaped card exactly as before", () => {
    render(
      <ActionCard title="Rename" state="pending" onApply={async () => {}} onDeny={async () => {}}>
        Body text
      </ActionCard>,
    );
    const root = screen.getByRole("group");

    expect(root.className).toBe(
      "chat-action-card my-2 flex flex-col gap-2 rounded-md border bg-card p-3 text-sm",
    );
    expect(root.querySelector(".chat-action-state")?.textContent).toBe("Waiting for your decision");
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Apply",
      "Deny",
    ]);
    expect(root.querySelector("ul")).toBeNull();
    expect(root.querySelector("textarea")).toBeNull();
    expect(root.querySelector("header")).toBeNull();
    expect(root.hasAttribute("aria-busy")).toBe(false);
  });

  it("draws the rows list before the children and the answer field after them", () => {
    const { rerender } = render(
      <ActionCard
        title="Rename"
        state="pending"
        rows={[{ label: "close_item", text: "Close PROJ-1206" }]}
        onApply={async () => {}}
        onDeny={async () => {}}
      >
        <p>Note body</p>
      </ActionCard>,
    );
    const list = screen.getByRole("list", { name: "Change set" });
    const note = screen.getByText("Note body");
    expect(list.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    rerender(
      <ActionCard title="Rename" state="pending" onSend={async () => {}}>
        <p>Note body</p>
      </ActionCard>,
    );
    const field = screen.getByRole("textbox", { name: "Your answer" });
    expect(note.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("draws the rows list with its labels and texts", () => {
    render(
      <ActionCard
        title="Rename"
        state="pending"
        rows={[
          { label: "close_item", text: "Close PROJ-1206" },
          { label: "outcome", text: "Closed" },
        ]}
        onApply={async () => {}}
        onDeny={async () => {}}
      />,
    );
    const list = screen.getByRole("list", { name: "Change set" });
    expect(list.textContent).toContain("close_item");
    expect(list.textContent).toContain("Close PROJ-1206");
    expect(list.textContent).toContain("outcome");
    expect(list.textContent).toContain("Closed");
  });

  it("draws the options list with the recommended mark on the first recommended option only", () => {
    const { rerender } = render(
      <ActionCard
        title="Gate"
        state="pending"
        options={[
          { id: "O1", text: "Ship it", recommended: true },
          { id: "O2", text: "Wait" },
        ]}
        onPick={async () => {}}
      />,
    );
    const list = screen.getByRole("list", { name: "Options" });
    expect(list.textContent).toContain("O1");
    expect(list.textContent).toContain("Ship it");
    expect(list.textContent).toContain("O2");
    expect(list.textContent).toContain("Wait");
    expect(screen.getAllByText("recommended")).toHaveLength(1);

    rerender(
      <ActionCard
        title="Gate"
        state="pending"
        options={[
          { id: "O1", text: "Ship it", recommended: true },
          { id: "O2", text: "Wait" },
          { id: "O3", text: "Drop", recommended: true },
        ]}
        onPick={async () => {}}
      />,
    );
    const mark = screen.getByText("recommended");
    expect(mark.closest("li")?.textContent).toContain("O1");
    expect(screen.getAllByText("recommended")).toHaveLength(1);
  });

  it("draws an empty rows list and keeps Apply and Deny", () => {
    render(
      <ActionCard
        title="Rename"
        state="pending"
        rows={[]}
        onApply={async () => {}}
        onDeny={async () => {}}
      />,
    );
    expect(screen.getByRole("list", { name: "Change set" }).querySelectorAll("li")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Deny" })).toBeTruthy();
  });

  it("puts Deny before Apply in a right-aligned row with the label, and Apply before Deny without it", () => {
    const { unmount } = render(
      <ActionCard
        title="Rename"
        state="pending"
        label="Needs your OK"
        rows={[{ label: "close_item", text: "Close" }]}
        onApply={async () => {}}
        onDeny={async () => {}}
      />,
    );
    let buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Deny", "Apply"]);
    expect(buttons[0].parentElement?.className).toContain("justify-end");
    unmount();

    render(<ActionCard title="Rename" state="pending" onApply={async () => {}} onDeny={async () => {}} />);
    buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Apply", "Deny"]);
    expect(buttons[0].parentElement?.className).not.toContain("justify-end");
  });

  it("draws option buttons in order with the recommended one last as the default variant", async () => {
    const onPick = vi.fn(async () => {});
    render(
      <ActionCard
        title="Gate"
        state="pending"
        options={[
          { id: "O1", text: "Ship it", recommended: true },
          { id: "O2", text: "Wait" },
        ]}
        onPick={onPick}
      />,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Pick O2", "Pick O1"]);
    expect(buttons[0].textContent).toBe("O2");
    expect(buttons[0].getAttribute("data-variant")).toBe("outline");
    expect(buttons[1].getAttribute("data-variant")).toBe("default");

    fireEvent.click(screen.getByRole("button", { name: "Pick O1" }));
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick).toHaveBeenCalledWith("O1");
  });

  it("keeps the option order and outlines every button when none is recommended", () => {
    render(
      <ActionCard
        title="Gate"
        state="pending"
        options={[
          { id: "O1", text: "Ship it" },
          { id: "O2", text: "Wait" },
        ]}
        onPick={async () => {}}
      />,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Pick O1", "Pick O2"]);
    expect(buttons.every((button) => button.getAttribute("data-variant") === "outline")).toBe(true);
  });

  it("disables Send for an empty or blank answer", () => {
    render(<ActionCard title="Gate" state="pending" onSend={async () => {}} />);
    const send = screen.getByRole("button", { name: "Send" });
    const field = screen.getByRole("textbox", { name: "Your answer" });
    expect(send.hasAttribute("disabled")).toBe(true);

    fireEvent.change(field, { target: { value: "   " } });
    expect(send.hasAttribute("disabled")).toBe(true);
  });

  it("sends the trimmed answer and keeps the draft", async () => {
    const onSend = vi.fn(async () => {});
    render(<ActionCard title="Gate" state="pending" onSend={onSend} />);
    const field = screen.getByRole("textbox", { name: "Your answer" }) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "  token A  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend).toHaveBeenCalledWith("token A");
    expect(field.value).toBe("  token A  ");
  });

  it("shows the spinner on the picked option and locks every button until the state changes", async () => {
    const pick = pendingAction();
    const { rerender } = render(
      <ActionCard
        title="Gate"
        state="pending"
        options={[
          { id: "O1", text: "Ship it", recommended: true },
          { id: "O2", text: "Wait" },
        ]}
        onPick={() => pick.promise}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pick O1" }));

    const running = screen.getByRole("button", { name: "Pick O1" });
    expect(running.getAttribute("data-pending")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Pick O2" }).hasAttribute("disabled")).toBe(true);

    await act(async () => pick.resolve());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Pick O2" }).hasAttribute("disabled")).toBe(true),
    );
    rerender(
      <ActionCard
        title="Gate"
        state="applied"
        options={[
          { id: "O1", text: "Ship it", recommended: true },
          { id: "O2", text: "Wait" },
        ]}
        onPick={async () => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Pick O2" })).toBeNull();
  });

  it("shows the reason of a rejected Send and enables Send again", async () => {
    render(
      <ActionCard
        title="Gate"
        state="pending"
        onSend={() => Promise.reject(new Error("Gate closed"))}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Your answer" }), {
      target: { value: "x" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Gate closed");
    expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(false);
  });

  it.each([
    ["pending", "--warning"],
    ["applied", "--success"],
    ["denied", "--muted-foreground"],
    ["refused", "--destructive"],
  ] as const)("tones the labelled card's border for %s with %s", (state, token) => {
    render(<ActionCard title="Gate" label="Needs your OK" state={state} onApply={async () => {}} />);
    const root = screen.getByRole("group");
    expect(root.getAttribute("data-state")).toBe(state);
    expect(root.className).toContain(token);
  });

  it("draws the header label and meta above the title, and no meta when it is unset", () => {
    const { container, rerender } = render(
      <ActionCard
        title="Close the epic"
        state="pending"
        label="Needs your OK · protected write"
        meta="PROJ-1206 · protected"
        onApply={async () => {}}
        onDeny={async () => {}}
      />,
    );
    const card = container.querySelector(".chat-action-card");
    const text = card?.textContent ?? "";
    expect(text.indexOf("Needs your OK · protected write")).toBe(0);
    expect(text.indexOf("PROJ-1206 · protected")).toBeGreaterThan(0);
    expect(text.indexOf("PROJ-1206 · protected")).toBeLessThan(text.indexOf("Close the epic"));
    rerender(
      <ActionCard
        title="Close the epic"
        state="pending"
        label="Needs your OK · protected write"
        onApply={async () => {}}
        onDeny={async () => {}}
      />,
    );
    expect(screen.queryByText("PROJ-1206 · protected")).toBeNull();
    expect(screen.getByText("Needs your OK · protected write")).toBeTruthy();
  });

  it("draws no result line and no state line while pending", () => {
    render(
      <ActionCard
        title="Rename"
        state="pending"
        label="Needs your OK"
        result="Done"
        onApply={async () => {}}
        onDeny={async () => {}}
      />,
    );
    expect(screen.queryByText("Done")).toBeNull();
    expect(document.querySelector(".chat-action-state")).toBeNull();
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
  });

  it("draws the result line after the rows and no buttons when applied", () => {
    render(
      <ActionCard
        title="Rename"
        state="applied"
        label="Needs your OK"
        rows={[{ label: "close_item", text: "Close PROJ-1206" }]}
        result="Applied. PROJ-1206 closed."
        onApply={async () => {}}
        onDeny={async () => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Deny" })).toBeNull();
    const list = screen.getByRole("list", { name: "Change set" });
    const line = screen.getByText("Applied. PROJ-1206 closed.");
    expect(list.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("draws the refusal reason in the end line when no result is set", () => {
    render(
      <ActionCard title="Rename" state="refused" label="Needs your OK" reason="Locked" onApply={async () => {}} />,
    );
    expect(screen.getByText("Refused: Locked")).toBeTruthy();
  });

  it("draws the state text in the state line when no label is set and result is set", () => {
    render(<ActionCard title="Rename" state="applied" result="Done" onUndo={async () => {}} />);
    expect(document.querySelector(".chat-action-state")?.textContent).toBe("Done");
  });

  it("keeps the options list and draws no option buttons when denied", () => {
    render(
      <ActionCard
        title="Gate"
        state="denied"
        label="Needs your decision"
        options={[{ id: "O1", text: "Ship it" }]}
        onPick={async () => {}}
      />,
    );
    expect(screen.getByRole("list", { name: "Options" })).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("draws no textbox and no Send when refused", () => {
    render(<ActionCard title="Gate" state="refused" label="Needs your answer" onSend={async () => {}} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("draws the result line before Undo in a labelled applied card", () => {
    render(
      <ActionCard
        title="Rename"
        state="applied"
        label="Needs your OK"
        result="Applied. PROJ-1206 closed."
        onApply={async () => {}}
        onUndo={async () => {}}
      />,
    );
    const line = screen.getByText("Applied. PROJ-1206 closed.");
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(line.compareDocumentPosition(undo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(undo.parentElement?.className).toContain("justify-end");
  });

  it("disables every button and the answer field and marks the group busy", () => {
    const onApply = vi.fn(async () => {});
    const onDeny = vi.fn(async () => {});
    const { unmount } = render(
      <ActionCard
        title="Rename"
        state="pending"
        rows={[{ label: "close_item", text: "Close" }]}
        busy
        onApply={onApply}
        onDeny={onDeny}
      />,
    );
    expect(screen.getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Deny" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("group").getAttribute("aria-busy")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).not.toHaveBeenCalled();
    expect(onDeny).not.toHaveBeenCalled();
    unmount();

    render(
      <ActionCard
        title="Gate"
        state="pending"
        options={[{ id: "O1", text: "Ship it" }, { id: "O2", text: "Wait" }]}
        busy
        onPick={async () => {}}
      />,
    );
    expect(screen.getAllByRole("button").every((button) => button.hasAttribute("disabled"))).toBe(true);
  });

  it("disables the answer field and Send while busy", () => {
    render(<ActionCard title="Gate" state="pending" busy onSend={async () => {}} />);
    expect(screen.getByRole("textbox", { name: "Your answer" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true);
  });

  it("sets no aria-busy on the group when busy is unset", () => {
    render(<ActionCard title="Rename" state="pending" onApply={async () => {}} />);
    expect(screen.getByRole("group").hasAttribute("aria-busy")).toBe(false);
  });

  it("keeps the buttons disabled while busy stays set after an action settles", async () => {
    const apply = pendingAction();
    const { rerender } = render(
      <ActionCard
        title="Rename"
        state="pending"
        busy={false}
        onApply={() => apply.promise}
        onUndo={async () => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    rerender(
      <ActionCard
        title="Rename"
        state="pending"
        busy
        onApply={() => apply.promise}
        onUndo={async () => {}}
      />,
    );
    await act(async () => apply.resolve());

    rerender(
      <ActionCard
        title="Rename"
        state="applied"
        busy
        onApply={() => apply.promise}
        onUndo={async () => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
  });

  it("applies the labels for Apply and Send", () => {
    const { unmount } = render(
      <ActionCard title="Rename" state="pending" onApply={async () => {}} onDeny={async () => {}} labels={{ apply: "Approve" }} />,
    );
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Deny" })).toBeTruthy();
    unmount();

    render(<ActionCard title="Gate" state="pending" onSend={async () => {}} labels={{ send: "Answer" }} />);
    expect(screen.getByRole("button", { name: "Answer" })).toBeTruthy();
  });
});

describe("ToolLine export", () => {
  it("is a component an app's tool can fall back to", () => {
    expect(typeof ToolLine).toBe("function");
  });
});

describe("RemoteTurnNotice", () => {
  const startedAt = "2026-11-02T10:05:00.000Z";

  it("renders the label in a status line in the box placement, with Stop", () => {
    render(<RemoteTurnNotice label="The agent is working on a reply…" onStop={() => {}} />);
    expect(screen.getByRole("status").textContent).toBe("The agent is working on a reply…");
    expect(screen.getByRole("button", { name: "Stop" }).getAttribute("type")).toBe("button");
  });

  it("appends the started time when startedAt is set", () => {
    render(
      <RemoteTurnNotice
        label="The agent is working on a reply…"
        startedAt={startedAt}
        onStop={() => {}}
      />,
    );
    const expected = `The agent is working on a reply… Started ${new Date(startedAt).toLocaleTimeString()}.`;
    expect(screen.getByRole("status").textContent).toBe(expected);
  });

  it("appends nothing for a null or absent startedAt", () => {
    const { unmount } = render(
      <RemoteTurnNotice label="Working" startedAt={null} onStop={() => {}} />,
    );
    expect(screen.getByRole("status").textContent).toBe("Working");
    unmount();
    render(<RemoteTurnNotice label="Working" onStop={() => {}} />);
    expect(screen.getByRole("status").textContent).toBe("Working");
  });

  it("calls onStop when Stop is pressed", () => {
    const onStop = vi.fn();
    render(<RemoteTurnNotice label="Working" onStop={onStop} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("uses the box classes by default", () => {
    const { container } = render(<RemoteTurnNotice label="Working" onStop={() => {}} />);
    const root = container.firstElementChild;
    expect(root?.classList.contains("rounded-md")).toBe(true);
    expect(root?.classList.contains("border")).toBe(true);
    expect(root?.classList.contains("border-b")).toBe(false);
    const stop = screen.getByRole("button", { name: "Stop" });
    expect(stop.classList.contains("text-destructive")).toBe(false);
  });

  it("uses the strip classes and the destructive Stop in the strip placement", () => {
    const onStop = vi.fn();
    const { container } = render(
      <RemoteTurnNotice placement="strip" label="Agent is replying" onStop={onStop} />,
    );
    const root = container.firstElementChild;
    expect(root?.classList.contains("border-b")).toBe(true);
    expect(root?.classList.contains("rounded-md")).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("Agent is replying");
    const stop = screen.getByRole("button", { name: "Stop" });
    for (const name of [
      "border-destructive",
      "bg-transparent",
      "text-destructive",
      "hover:bg-destructive/10",
      "hover:text-destructive",
    ]) {
      expect(stop.classList.contains(name)).toBe(true);
    }
    fireEvent.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});

/** A reply the test feeds one event at a time, so the thread can grow while the run is open. */
function controlledReply() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(created) {
      controller = created;
    },
  });
  const replyFetch = (async () => new Response(stream, { status: 200 })) as unknown as typeof fetch;
  return {
    fetch: replyFetch,
    push(...events: object[]) {
      for (const event of events) {
        controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`));
      }
    },
  };
}

/** A chat whose reply the test controls. */
function ControlledChat({
  reply,
  ...thread
}: { readonly reply: ReturnType<typeof controlledReply> } & ComponentProps<typeof Thread>) {
  const adapter = createChatAdapter({
    endpoint: () => "/api/chat",
    body: (request) => request,
    session: { load: () => null, save: () => {} },
    fetch: reply.fetch,
  });
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread {...thread} />
    </AssistantRuntimeProvider>
  );
}

/**
 * Gives the viewport a fixed geometry. jsdom has no layout, so the scroll tests set the
 * numbers the controller reads. `scrollTo` moves `scrollTop` like a browser would.
 */
function stubViewportGeometry(viewport: HTMLElement) {
  const geometry = { scrollTop: 0, scrollHeight: 1000, clientHeight: 400 };
  Object.defineProperty(viewport, "scrollTop", {
    configurable: true,
    get: () => geometry.scrollTop,
    set: (value: number) => {
      geometry.scrollTop = value;
    },
  });
  Object.defineProperty(viewport, "scrollHeight", {
    configurable: true,
    get: () => geometry.scrollHeight,
  });
  Object.defineProperty(viewport, "clientHeight", {
    configurable: true,
    get: () => geometry.clientHeight,
  });
  const scrollTo = vi.fn((options: ScrollToOptions) => {
    geometry.scrollTop = options.top ?? geometry.scrollTop;
  });
  viewport.scrollTo = scrollTo as unknown as typeof viewport.scrollTo;
  return { geometry, scrollTo };
}

function viewportOf(): HTMLElement {
  const viewport = document.querySelector<HTMLElement>(".chat-viewport");
  if (viewport === null) throw new Error("no viewport");
  return viewport;
}

describe("Thread scroll", () => {
  it("bounds the root to its container and makes the viewport scroll", () => {
    render(<Chat events={[]} />);
    const root = document.querySelector(".chat-thread");
    for (const name of ["h-full", "max-h-dvh", "min-h-0", "flex-1"]) {
      expect(root?.classList.contains(name), name).toBe(true);
    }
    expect(viewportOf().classList.contains("overflow-y-auto")).toBe(true);
  });

  it("follows new text while the reader is at the bottom", async () => {
    const reply = controlledReply();
    render(<ControlledChat reply={reply} />);
    const viewport = viewportOf();
    const { geometry, scrollTo } = stubViewportGeometry(viewport);
    geometry.scrollTop = 600;
    fireEvent.scroll(viewport);

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    reply.push({ type: "text", text: "Line one." });
    expect(await screen.findByText("Line one.")).toBeTruthy();
    scrollTo.mockClear();

    geometry.scrollHeight = 1400;
    reply.push({ type: "text", text: " Line two." });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(geometry.scrollTop).toBe(1400);
  });

  it("does not move the view when new text arrives after the reader scrolled up", async () => {
    const reply = controlledReply();
    render(<ControlledChat reply={reply} />);
    const viewport = viewportOf();
    const { geometry, scrollTo } = stubViewportGeometry(viewport);
    geometry.scrollTop = 600;
    fireEvent.scroll(viewport);

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    reply.push({ type: "text", text: "Line one." });
    expect(await screen.findByText("Line one.")).toBeTruthy();

    geometry.scrollTop = 100;
    fireEvent.scroll(viewport);
    scrollTo.mockClear();
    geometry.scrollHeight = 1400;
    reply.push({ type: "text", text: " Line two." });
    expect(await screen.findByText(/Line two\./)).toBeTruthy();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(geometry.scrollTop).toBe(100);
  });

  it("follows again after the reader scrolls back to the bottom", async () => {
    const reply = controlledReply();
    render(<ControlledChat reply={reply} />);
    const viewport = viewportOf();
    const { geometry, scrollTo } = stubViewportGeometry(viewport);
    geometry.scrollTop = 600;
    fireEvent.scroll(viewport);

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    reply.push({ type: "text", text: "Line one." });
    expect(await screen.findByText("Line one.")).toBeTruthy();

    geometry.scrollTop = 100;
    fireEvent.scroll(viewport);
    geometry.scrollTop = 600;
    fireEvent.scroll(viewport);
    scrollTo.mockClear();
    geometry.scrollHeight = 1400;
    reply.push({ type: "text", text: " Line two." });
    await waitFor(() => expect(geometry.scrollTop).toBe(1400));
  });

  it("scrolls to the bottom when a Send is made while scrolled up", async () => {
    const reply = controlledReply();
    render(<ControlledChat reply={reply} />);
    const viewport = viewportOf();
    const { geometry } = stubViewportGeometry(viewport);
    geometry.scrollTop = 100;
    fireEvent.scroll(viewport);

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(geometry.scrollTop).toBe(geometry.scrollHeight));
  });
});

describe("Thread draft", () => {
  it("keeps typed text after an unmount and a new mount with the same draftKey", () => {
    const first = render(<Chat events={[]} draftKey="chat-a" />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "half" } });
    first.unmount();

    render(<Chat events={[]} draftKey="chat-a" />);
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("half");
  });

  it("shows no text of another draftKey", () => {
    const first = render(<Chat events={[]} draftKey="a" />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "half" } });
    first.unmount();

    render(<Chat events={[]} draftKey="b" />);
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("");
  });

  it("swaps the text when a mounted thread changes its draftKey, and keeps the old draft", () => {
    const { rerender } = render(<Chat events={[]} draftKey="a" />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "half" } });
    rerender(<Chat events={[]} draftKey="b" />);
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("");
    rerender(<Chat events={[]} draftKey="a" />);
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("half");
  });

  it("clears the stored draft when the message is sent", async () => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} draftKey="chat-s" />);
    send("Sent text");
    expect(await screen.findByText("Reply.")).toBeTruthy();
    expect(window.localStorage.getItem("shared-chat.draft.chat-s")).toBeNull();
  });

  it("stores nothing when draftKey is null", () => {
    render(<Chat events={[]} draftKey={null} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "half" } });
    const keys = Object.keys(window.localStorage).filter((key) => key.startsWith("shared-chat.draft."));
    expect(keys).toEqual([]);
  });

  it("restores the draft into the input override", () => {
    const first = render(<Chat events={[]} draftKey="chat-o" />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "half" } });
    first.unmount();

    render(
      <Chat
        events={[]}
        draftKey="chat-o"
        input={<ComposerPrimitive.Input aria-label="Custom input" />}
      />,
    );
    expect((screen.getByLabelText("Custom input") as HTMLTextAreaElement).value).toBe("half");
  });

  it("uses the page path and query as the key when draftKey is unset", () => {
    render(<Chat events={[]} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "half" } });
    const key = `shared-chat.draft.${window.location.pathname}${window.location.search}`;
    const stored = JSON.parse(window.localStorage.getItem(key) ?? "null") as { text: string };
    expect(stored.text).toBe("half");
  });
});

describe("Thread keyboard", () => {
  function keyDown(key: string, init: KeyboardEventInit = {}) {
    fireEvent.keyDown(screen.getByLabelText("Message"), { key, ...init });
  }

  it("keeps Enter as a newline: no send, the text stays", () => {
    const { container } = render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    keyDown("Enter");
    expect(container.querySelector(".chat-message-user")).toBeNull();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Read my note");
  });

  it("sends on Shift+Enter", async () => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    keyDown("Enter", { shiftKey: true });
    await waitFor(() =>
      expect(document.querySelector(".chat-message-user")?.textContent).toBe("Read my note"),
    );
  });

  it("sends nothing on Meta+Enter with integratedComposer off", () => {
    const { container } = render(<Chat events={[]} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    keyDown("Enter", { metaKey: true });
    expect(container.querySelector(".chat-message-user")).toBeNull();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Read my note");
  });

  it("sends nothing on Shift+Enter with an empty composer", () => {
    const { container } = render(<Chat events={[]} />);
    keyDown("Enter", { shiftKey: true });
    expect(container.querySelector(".chat-message-user")).toBeNull();
  });

  it("sends nothing on Shift+Enter during a run", async () => {
    const { container } = render(<Chat events={[]} hang />);
    send("First");
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Second" } });
    keyDown("Enter", { shiftKey: true });
    expect(container.querySelectorAll(".chat-message-user")).toHaveLength(1);
  });

  it("sends nothing on Enter while the text is composing", () => {
    const { container } = render(<Chat events={[]} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    keyDown("Enter", { shiftKey: true, isComposing: true });
    expect(container.querySelector(".chat-message-user")).toBeNull();
  });

  it("applies the same keys to the input override", async () => {
    const override = <ComposerPrimitive.Input aria-label="Custom input" />;
    const { container } = render(
      <Chat events={[{ type: "text", text: "Reply." }, DONE]} input={override} />,
    );
    const custom = screen.getByLabelText("Custom input");
    fireEvent.change(custom, { target: { value: "Enter text" } });
    fireEvent.keyDown(custom, { key: "Enter" });
    expect(container.querySelector(".chat-message-user")).toBeNull();
    fireEvent.keyDown(custom, { key: "Enter", shiftKey: true });
    await waitFor(() =>
      expect(document.querySelector(".chat-message-user")?.textContent).toBe("Enter text"),
    );
  });

  it("shows the default helper line and names the default input with it", () => {
    render(<Chat events={[]} />);
    const hint = document.querySelector(".chat-composer-hint");
    expect(hint?.textContent).toBe("Shift+Enter to send. Enter adds a new line.");
    expect(screen.getByLabelText("Message").getAttribute("aria-describedby")).toBe(hint?.id);
  });
});

describe("Thread composer input hook", () => {
  type EnterHandler = (event: ReactKeyboardEvent<HTMLElement>) => void;

  function AppInput({ onEnter }: { readonly onEnter?: EnterHandler }) {
    const { hintId } = useThreadComposerInput({ onEnter });
    return <ComposerPrimitive.Input aria-label="Custom input" aria-describedby={hintId} />;
  }

  function keyDown(element: HTMLElement, key: string, init: KeyboardEventInit = {}) {
    fireEvent.keyDown(element, { key, ...init });
  }

  it("stops the send and the new line when onEnter prevents the default", () => {
    const onEnter = vi.fn((event: ReactKeyboardEvent<HTMLElement>) => event.preventDefault());
    const { container } = render(
      <Chat events={[{ type: "text", text: "Reply." }, DONE]} input={<AppInput onEnter={onEnter} />} />,
    );
    const custom = screen.getByLabelText("Custom input");
    fireEvent.change(custom, { target: { value: "Read my note" } });
    keyDown(custom, "Enter");
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".chat-message-user")).toBeNull();
    expect((custom as HTMLTextAreaElement).value).toBe("Read my note");
  });

  it("stops Shift+Enter when onEnter prevents the default", () => {
    const onEnter = vi.fn((event: ReactKeyboardEvent<HTMLElement>) => event.preventDefault());
    const { container } = render(
      <Chat events={[{ type: "text", text: "Reply." }, DONE]} input={<AppInput onEnter={onEnter} />} />,
    );
    const custom = screen.getByLabelText("Custom input");
    fireEvent.change(custom, { target: { value: "Read my note" } });
    keyDown(custom, "Enter", { shiftKey: true });
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".chat-message-user")).toBeNull();
    expect((custom as HTMLTextAreaElement).value).toBe("Read my note");
  });

  it("keeps the package keys when onEnter does not prevent the default", async () => {
    const onEnter = vi.fn();
    const { container } = render(
      <Chat events={[{ type: "text", text: "Reply." }, DONE]} input={<AppInput onEnter={onEnter} />} />,
    );
    const custom = screen.getByLabelText("Custom input");
    fireEvent.change(custom, { target: { value: "Read my note" } });
    keyDown(custom, "Enter");
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".chat-message-user")).toBeNull();
    keyDown(custom, "Enter", { shiftKey: true });
    await waitFor(() =>
      expect(document.querySelector(".chat-message-user")?.textContent).toBe("Read my note"),
    );
  });

  it("does not call onEnter while the text is composing", () => {
    const onEnter = vi.fn((event: ReactKeyboardEvent<HTMLElement>) => event.preventDefault());
    render(<Chat events={[]} input={<AppInput onEnter={onEnter} />} />);
    const custom = screen.getByLabelText("Custom input");
    fireEvent.change(custom, { target: { value: "Read my note" } });
    keyDown(custom, "Enter", { isComposing: true });
    expect(onEnter).not.toHaveBeenCalled();
  });

  it("gives onEnter the Send button as the target of Enter from the button", () => {
    let target: EventTarget | null = null;
    const onEnter = vi.fn((event: ReactKeyboardEvent<HTMLElement>) => {
      target = event.target;
      event.preventDefault();
    });
    render(<Chat events={[]} input={<AppInput onEnter={onEnter} />} />);
    fireEvent.change(screen.getByLabelText("Custom input"), { target: { value: "Read my note" } });
    const send = screen.getByRole("button", { name: "Send" });
    keyDown(send, "Enter");
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(target).toBe(send);
  });

  it("calls the newest onEnter after a rerender and not the old one", () => {
    const first = vi.fn();
    const second = vi.fn((event: ReactKeyboardEvent<HTMLElement>) => event.preventDefault());
    const { rerender } = render(<Chat events={[]} input={<AppInput onEnter={first} />} />);
    rerender(<Chat events={[]} input={<AppInput onEnter={second} />} />);
    keyDown(screen.getByLabelText("Custom input"), "Enter");
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("stops calling onEnter once its input unmounts", () => {
    const onEnter = vi.fn();
    const { rerender } = render(<Chat events={[]} input={<AppInput onEnter={onEnter} />} />);
    rerender(<Chat events={[]} />);
    keyDown(screen.getByLabelText("Message"), "Enter");
    expect(onEnter).not.toHaveBeenCalled();
  });

  it("gives the app input the helper line id as aria-describedby", () => {
    render(<Chat events={[]} input={<AppInput />} />);
    const hint = document.querySelector(".chat-composer-hint");
    expect(hint?.id).toBeTruthy();
    expect(screen.getByLabelText("Custom input").getAttribute("aria-describedby")).toBe(hint?.id);
  });

  it("throws outside a Thread composer", () => {
    function Stray() {
      useThreadComposerInput();
      return null;
    }
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => render(<Stray />)).toThrow("useThreadComposerInput");
    } finally {
      error.mockRestore();
    }
  });
});

/** A reply that stays open. Stop is what ends it. */
function pendingAction() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("usePendingAction and PendingButton", () => {
  it("shows pending, aria-busy, the spinner and the pending label in the click's render", () => {
    const action = pendingAction();
    render(
      <PendingButton onAction={() => action.promise} pendingLabel="Retrying…">
        Retry
      </PendingButton>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    const button = screen.getByRole("button", { name: "Retrying…" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.hasAttribute("data-pending")).toBe(true);
    expect(button.querySelector(".motion-safe\\:animate-spin")).not.toBeNull();
    action.resolve();
  });

  it("calls the action once for two clicks in one tick", () => {
    const action = pendingAction();
    const onAction = vi.fn(() => action.promise);
    render(<PendingButton onAction={onAction}>Retry</PendingButton>);
    const button = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onAction).toHaveBeenCalledTimes(1);
    action.resolve();
  });

  it("clears pending and shows the reason of a rejected Error", async () => {
    const action = pendingAction();
    render(<PendingButton onAction={() => action.promise}>Retry</PendingButton>);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    action.reject(new Error("Conflict"));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Conflict");
    const button = screen.getByRole("button", { name: "Retry" });
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.hasAttribute("aria-busy")).toBe(false);
  });

  it("shows the fallback reason for a rejection with an empty non-Error value", async () => {
    render(<PendingButton onAction={() => Promise.reject("")}>Retry</PendingButton>);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The action failed.");
  });

  it("clears the alert at the next click", async () => {
    let fail = true;
    render(
      <PendingButton onAction={() => (fail ? Promise.reject(new Error("Conflict")) : Promise.resolve())}>
        Retry
      </PendingButton>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("alert")).toBeTruthy();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("does not warn about a state update after unmount while pending", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const action = pendingAction();
    const { unmount } = render(<PendingButton onAction={() => action.promise}>Retry</PendingButton>);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    unmount();
    action.resolve();
    await action.promise;
    await Promise.resolve();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("Thread Send and Stop", () => {
  it("ignores a Stop click within 500 ms after Send, so the run keeps going", async () => {
    const onStop = vi.fn();
    render(<Chat events={[]} hang onStop={onStop} />);
    send();
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(onStop).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("stops the run on a Stop click after the guard window", async () => {
    const onStop = vi.fn();
    render(<Chat events={[]} hang onStop={onStop} />);
    send();
    const stopButton = await screen.findByRole("button", { name: "Stop" });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(stopButton);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
  });

  it("shows one disabled Stopping button until a pending onStop settles", async () => {
    const stop = pendingAction();
    render(<Chat events={[]} hang onStop={() => stop.promise} />);
    send();
    const stopButton = await screen.findByRole("button", { name: "Stop" });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(stopButton);

    const stopping = screen.getByRole("button", { name: "Stopping…" });
    expect(stopping.hasAttribute("disabled")).toBe(true);
    expect(stopping.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();

    stop.resolve();
    expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stopping…" })).toBeNull();
  });

  it("shows a rejected onStop reason in the composer, and clears it at the next Send", async () => {
    const onStop = () => Promise.reject(new Error("busy"));
    render(<Chat events={[]} hang onStop={onStop} />);
    send("First");
    const stopButton = await screen.findByRole("button", { name: "Stop" });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(stopButton);

    expect((await screen.findByRole("alert")).textContent).toBe("busy");
    moveClockPast(GUARD_MS * 2 + 200);
    send("Second");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("looks as today when onStop returns void", async () => {
    const onStop = vi.fn();
    render(<Chat events={[]} hang onStop={onStop} />);
    send();
    const stopButton = await screen.findByRole("button", { name: "Stop" });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(stopButton);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[aria-busy]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Stopping…" })).toBeNull();
  });

  it("sends nothing on Shift+Enter while a pending stop has not settled, and sends after it does", async () => {
    const stop = pendingAction();
    const { container } = render(<Chat events={[]} hang onStop={() => stop.promise} />);
    send("First");
    const stopButton = await screen.findByRole("button", { name: "Stop" });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(stopButton);
    await screen.findByRole("button", { name: "Stopping…" });
    await waitFor(() => expect(document.querySelector(".chat-thinking")).toBeNull());

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Second" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: true });
    expect(container.querySelectorAll(".chat-message-user")).toHaveLength(1);

    stop.resolve();
    await screen.findByRole("button", { name: "Send" });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: true });
    await waitFor(() => expect(container.querySelectorAll(".chat-message-user")).toHaveLength(2));
  });

  it("shows the Thinking row and Stop as the run starts, before any event", async () => {
    render(<Chat events={[]} hang />);
    send();
    // The runtime flips to running after the click's microtasks, not inside the click's render.
    // The first frame after the click shows the running row, with no first event.
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(document.querySelector(".chat-thinking")).not.toBeNull();
  });
});

describe("RemoteTurnNotice pending", () => {
  it("disables Stop, sets aria-busy and shows Stopping… while onStop is pending", () => {
    const stop = pendingAction();
    render(<RemoteTurnNotice label="Working" onStop={() => stop.promise} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    const button = screen.getByRole("button", { name: "Stopping…" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    stop.resolve();
  });

  it("shows a rejected onStop reason inside the strip notice and keeps the strip classes", async () => {
    const { container } = render(
      <RemoteTurnNotice
        placement="strip"
        label="Agent is replying"
        onStop={() => Promise.reject(new Error("Not allowed"))}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Not allowed");
    expect(container.firstElementChild?.contains(alert)).toBe(true);
    expect(container.firstElementChild?.classList.contains("border-b")).toBe(true);
  });

  it("looks as today when onStop returns void", () => {
    render(<RemoteTurnNotice label="Working" onStop={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByRole("button", { name: "Stop" }).hasAttribute("aria-busy")).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Thread labels and density", () => {
  it("replaces the Send button's accessible name in the default layout", () => {
    render(<Chat events={[]} labels={{ send: "Ask" }} />);
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("replaces the Send and Stop texts in the labelled layout", async () => {
    render(
      <Chat
        events={[]}
        hang
        speakers={{ user: "You", assistant: "Agent" }}
        labels={{ send: "Ask", stop: "Halt" }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByRole("button", { name: "Halt" })).toBeTruthy();
  });

  it("replaces the helper line text", () => {
    render(<Chat events={[]} labels={{ keyboardHint: "Enter sends." }} />);
    expect(document.querySelector(".chat-composer-hint")?.textContent).toBe("Enter sends.");
  });

  it("uses the comfortable classes and data-density by default", () => {
    render(<Chat events={[]} />);
    expect(document.querySelector(".chat-thread")?.getAttribute("data-density")).toBe("comfortable");
    expect(viewportOf().classList.contains("gap-4")).toBe(true);
    expect(viewportOf().classList.contains("p-4")).toBe(true);
    expect(document.querySelector(".chat-composer")?.classList.contains("p-3")).toBe(true);
  });

  it("tightens the viewport and the composer with density compact", () => {
    render(<Chat events={[]} density="compact" />);
    expect(document.querySelector(".chat-thread")?.getAttribute("data-density")).toBe("compact");
    expect(viewportOf().classList.contains("gap-2")).toBe(true);
    expect(viewportOf().classList.contains("p-2")).toBe(true);
    expect(viewportOf().classList.contains("gap-4")).toBe(false);
    const composer = document.querySelector(".chat-composer");
    expect(composer?.classList.contains("p-2")).toBe(true);
    expect(composer?.classList.contains("gap-1.5")).toBe(true);
  });
});

describe("Thread integratedComposer", () => {
  function picker(overrides: Partial<ChatModelPicker> = {}): ChatModelPicker {
    return {
      models: ["opus", "sonnet"],
      efforts: ["low", "max"],
      value: { model: "opus", effort: "low" },
      onChange: vi.fn(),
      ...overrides,
    };
  }

  it("TC1: draws one box with the textarea, then a bar with attach and the picker left and the hint and Send right", () => {
    render(<Chat events={[]} integratedComposer attachments modelPicker={picker()} />);

    const box = document.querySelector(".chat-composer-box");
    expect(box).not.toBeNull();
    expect(box!.querySelector("textarea.chat-input")).not.toBeNull();

    const bar = box!.querySelector(".chat-composer-bar");
    expect(bar).not.toBeNull();
    const tools = bar!.querySelector(".chat-composer-tools");
    const sendArea = bar!.querySelector(".chat-composer-send");
    expect(tools).not.toBeNull();
    expect(sendArea).not.toBeNull();
    expect(bar!.firstElementChild).toBe(tools);
    expect(bar!.lastElementChild).toBe(sendArea);

    const attach = tools!.querySelector(".chat-attach");
    const options = tools!.querySelector(".chat-composer-options");
    expect(attach).not.toBeNull();
    expect(options).not.toBeNull();
    expect(
      attach!.compareDocumentPosition(options!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const hint = sendArea!.querySelector("kbd.chat-send-key");
    expect(hint?.textContent).toBe("⌘↵");
    const sendButton = screen.getByRole("button", { name: "Send" });
    expect(sendArea!.contains(sendButton)).toBe(true);
    expect(
      hint!.compareDocumentPosition(sendButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("TC2: replaces the hint with labels.sendKey", () => {
    render(<Chat events={[]} integratedComposer labels={{ sendKey: "Ctrl↵" }} />);
    expect(document.querySelector("kbd.chat-send-key")?.textContent).toBe("Ctrl↵");
  });

  it.each([
    ["Meta", { metaKey: true }],
    ["Ctrl", { ctrlKey: true }],
    ["Shift", { shiftKey: true }],
  ])("TC3: sends on %s+Enter", async (_name, init) => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} integratedComposer />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", ...init });
    await waitFor(() =>
      expect(document.querySelector(".chat-message-user")?.textContent).toBe("Read my note"),
    );
  });

  it("TC4: while a run is active with messageQueue, the bar holds Stop and Queue and no Send", async () => {
    render(<Chat events={[]} hang integratedComposer messageQueue />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });

    const sendArea = document.querySelector(".chat-composer-send");
    expect(sendArea).not.toBeNull();
    expect(sendArea!.textContent).toContain("Stop");
    expect(sendArea!.textContent).toContain("Queue");
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("TC5: puts the dialog modelPicker trigger in the bar", () => {
    render(<Chat events={[]} integratedComposer modelPicker={picker({ mode: "dialog" })} />);
    const bar = document.querySelector(".chat-composer-bar");
    const trigger = screen.getByRole("button", { name: /^Model and effort:/ });
    expect(bar?.contains(trigger)).toBe(true);
  });
});

describe("Thread modelPicker", () => {
  function picker(onChange = vi.fn()) {
    return {
      models: ["opus", "sonnet"],
      efforts: ["low", "max"],
      value: { model: "opus", effort: "low" },
      onChange,
    };
  }

  it("shows a Model and an Effort select with the options and the value", () => {
    render(<Chat events={[]} modelPicker={picker()} />);
    const model = screen.getByLabelText("Model") as HTMLSelectElement;
    const effort = screen.getByLabelText("Effort") as HTMLSelectElement;
    expect(model.value).toBe("opus");
    expect(effort.value).toBe("low");
    expect([...model.options].map((option) => option.value)).toEqual(["opus", "sonnet"]);
    expect([...effort.options].map((option) => option.value)).toEqual(["low", "max"]);
  });

  it("calls onChange with the changed field and the other field kept", () => {
    const onChange = vi.fn();
    render(<Chat events={[]} modelPicker={picker(onChange)} />);
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "max" } });
    expect(onChange).toHaveBeenCalledWith({ model: "opus", effort: "max" });
  });

  it("disables both selects while restoring or disabled", () => {
    const { unmount } = render(<Chat events={[]} restoring modelPicker={picker()} />);
    expect(screen.getByLabelText("Model").matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("Effort").matches(":disabled")).toBe(true);
    unmount();
    render(<Chat events={[]} disabled modelPicker={picker()} />);
    expect(screen.getByLabelText("Model").matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("Effort").matches(":disabled")).toBe(true);
  });

  it("keeps both selects enabled during a run", async () => {
    render(<Chat events={[]} hang modelPicker={picker()} />);
    send();
    await screen.findByRole("button", { name: "Stop" });
    expect(screen.getByLabelText("Model").matches(":disabled")).toBe(false);
    expect(screen.getByLabelText("Effort").matches(":disabled")).toBe(false);
  });

  it("shows no picker with readOnly", () => {
    render(<Chat events={[]} readOnly modelPicker={picker()} />);
    expect(document.querySelector("select")).toBeNull();
  });
});

describe("Thread modelPicker dialog", () => {
  type EnterHandler = (event: ReactKeyboardEvent<HTMLElement>) => void;

  function AppInput({ onEnter }: { readonly onEnter?: EnterHandler }) {
    const { hintId } = useThreadComposerInput({ onEnter });
    return <ComposerPrimitive.Input aria-label="Custom input" aria-describedby={hintId} />;
  }

  function dialogPicker(overrides: Partial<ChatModelPicker> = {}): ChatModelPicker {
    return {
      models: ["opus", "sonnet"],
      efforts: ["low", "medium", "high"],
      value: { model: "sonnet", effort: "medium" },
      onChange: vi.fn(),
      mode: "dialog",
      ...overrides,
    };
  }

  function trigger(): HTMLElement {
    return screen.getByRole("button", { name: /^Model and effort:/ });
  }

  function openDialog(): HTMLElement {
    fireEvent.click(trigger());
    return screen.getByRole("dialog", { name: "Change model for this chat" });
  }

  function buttonNamed(name: string): HTMLButtonElement {
    return screen.getByRole("button", { name }) as HTMLButtonElement;
  }

  it("TC1: draws no select and a button that reads the pair while closed", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ value: { model: "opus", effort: "low" } })} />);
    expect(document.querySelector("select")).toBeNull();
    const button = screen.getByRole("button", { name: "Model and effort: opus · low. Change" });
    expect(button.textContent).toBe("opus · low");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("TC2: keeps the button enabled during a run", async () => {
    render(<Chat events={[]} hang modelPicker={dialogPicker()} />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    expect(trigger().matches(":disabled")).toBe(false);
  });

  it("TC3: disables the button while restoring or disabled", () => {
    const { unmount } = render(<Chat events={[]} restoring modelPicker={dialogPicker()} />);
    expect(trigger().matches(":disabled")).toBe(true);
    unmount();
    render(<Chat events={[]} disabled modelPicker={dialogPicker()} />);
    expect(trigger().matches(":disabled")).toBe(true);
  });

  it("TC4: draws no button with readOnly", () => {
    render(<Chat events={[]} readOnly modelPicker={dialogPicker()} />);
    expect(screen.queryByRole("button", { name: /^Model and effort:/ })).toBeNull();
  });

  it("TC5: keeps the inline selects with mode 'selects'", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ mode: "selects" })} />);
    expect(screen.getByLabelText("Model")).toBeTruthy();
    expect(screen.getByLabelText("Effort")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Model and effort:/ })).toBeNull();
  });

  it("opens a dialog with the title, the Now line and both selects on the value", () => {
    render(<Chat events={[]} modelPicker={dialogPicker()} />);
    const dialog = openDialog();
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(dialog.textContent).toContain("Now: sonnet · medium. Applies from your next message.");
    expect((screen.getByLabelText("Model") as HTMLSelectElement).value).toBe("sonnet");
    expect((screen.getByLabelText("Effort") as HTMLSelectElement).value).toBe("medium");
  });

  it("TC1 of 1.3: shows no alert, no status and a disabled 'No change' with no change", () => {
    render(<Chat events={[]} modelPicker={dialogPicker()} />);
    openDialog();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    const confirm = buttonNamed("No change");
    expect(confirm.disabled).toBe(true);
  });

  it("TC2 of 1.3: shows the warning with the token count and 'Switch to <model>'", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ tokens: 48200 })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("48.2k tokens");
    expect(alert.textContent).toContain("A model switch drops the cache.");
    expect(buttonNamed("Switch to opus").disabled).toBe(false);
  });

  it("TC3 of 1.3: without tokens the warning says the chat is re-read without cache", () => {
    render(<Chat events={[]} modelPicker={dialogPicker()} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    expect(screen.getByRole("alert").textContent).toContain(
      "re-reads this whole chat without cache",
    );
    expect(screen.getByRole("alert").textContent).not.toContain("tokens");
  });

  it("TC4 of 1.3: one token reads '1 token'", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ tokens: 1 })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    expect(screen.getByRole("alert").textContent).toContain("1 token,");
  });

  it("TC5 of 1.3: a model and an effort change shows the warning and 'Switch to <model>'", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ tokens: 48200 })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "high" } });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(buttonNamed("Switch to opus")).toBeTruthy();
  });

  it("TC6 of 1.3: an effort-only change shows the note and 'Use <effort> effort'", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ tokens: 48200 })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "high" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain(
      "An effort change keeps the cache. It applies from your next message.",
    );
    expect(buttonNamed("Use high effort").disabled).toBe(false);
  });

  it("TC7 of 1.3: confirm calls onChange once with the draft and closes", () => {
    const onChange = vi.fn();
    render(<Chat events={[]} modelPicker={dialogPicker({ onChange })} />);
    const dialog = openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    fireEvent.click(buttonNamed("Switch to opus"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ model: "opus", effort: "medium" });
    expect(document.body.contains(dialog)).toBe(false);
  });

  it("TC8 of 1.3: Cancel drops the draft, calls nothing, and reopening starts from value", () => {
    const onChange = vi.fn();
    render(<Chat events={[]} modelPicker={dialogPicker({ onChange })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    fireEvent.click(buttonNamed("Cancel"));
    expect(onChange).not.toHaveBeenCalled();
    openDialog();
    expect((screen.getByLabelText("Model") as HTMLSelectElement).value).toBe("sonnet");
    expect(buttonNamed("No change").disabled).toBe(true);
  });

  it("Esc and an outside click close the dialog and call nothing", async () => {
    const onChange = vi.fn();
    render(<Chat events={[]} modelPicker={dialogPicker({ onChange })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "high" } });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    openDialog();
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "high" } });
    // Radix adds its outside-pointer listener on a zero-delay timer after open, and for the
    // primary button it dismisses on the click that follows the pointer down.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("TC1 of 1.5: Enter on the confirm button does not send, and onEnter is not called", () => {
    const onEnter = vi.fn();
    const onChange = vi.fn();
    render(
      <Chat
        events={[{ type: "text", text: "Reply." }, DONE]}
        input={<AppInput onEnter={onEnter} />}
        modelPicker={dialogPicker({ onChange })}
      />,
    );
    fireEvent.change(screen.getByLabelText("Custom input"), { target: { value: "Read my note" } });
    openDialog();
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "high" } });
    const confirm = buttonNamed("Use high effort");
    fireEvent.keyDown(confirm, { key: "Enter" });
    fireEvent.click(confirm);
    expect(onEnter).not.toHaveBeenCalled();
    expect(document.querySelector(".chat-message-user")).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("TC2 of 1.5: Shift+Enter in the dialog does not send the composer", () => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} modelPicker={dialogPicker()} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    openDialog();
    fireEvent.keyDown(screen.getByLabelText("Effort"), { key: "Enter", shiftKey: true });
    expect(document.querySelector(".chat-message-user")).toBeNull();
    expect(composerText()).toBe("Read my note");
  });

  it("TC3 of 1.5: Esc in the dialog during a run closes the dialog and keeps Stop", async () => {
    const onStop = vi.fn();
    render(
      <Chat events={[]} hang messageQueue onStop={onStop} modelPicker={dialogPicker()} />,
    );
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    openDialog();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(onStop).not.toHaveBeenCalled();
  });

  it("TC4 of 1.5: Shift+Enter in the composer with the dialog closed still sends", async () => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} modelPicker={dialogPicker()} />);
    typeAndKey("Read my note", "Enter", { shiftKey: true });
    await waitFor(() =>
      expect(document.querySelectorAll(".chat-message-user")).toHaveLength(1),
    );
  });

  it("uses only theme tokens: no hex and no fixed palette class in the open dialog", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ tokens: 48200 })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "high" } });
    const palette =
      /\b(amber|orange|yellow|green|red|blue|emerald|lime|sky|rose|pink|purple|violet|indigo|teal|cyan|fuchsia|slate|gray|zinc|neutral|stone)-\d/;
    const parts = [trigger(), ...document.querySelectorAll(".chat-model-switch *"), ...document.querySelectorAll(".chat-model-switch")];
    for (const part of parts) {
      const className = part.getAttribute("class") ?? "";
      expect(className).not.toMatch(/#[0-9a-f]{3,8}/i);
      expect(className).not.toMatch(palette);
    }
  });

  it("uses the --warning token, with the --primary fallback, on the warning box", () => {
    render(<Chat events={[]} modelPicker={dialogPicker({ tokens: 48200 })} />);
    openDialog();
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "opus" } });
    expect(screen.getByRole("alert").className).toContain("var(--warning,var(--primary))");
  });
});

describe("Thread modelPicker harnesses", () => {
  const effortsAll = ["low", "medium", "high", "max"];
  const harnesses: ChatHarnessGroup[] = [
    {
      harness: "claude-code",
      label: "Claude Code",
      models: [
        { model: "opus", efforts: effortsAll },
        { model: "sonnet", efforts: effortsAll },
      ],
    },
    {
      harness: "agy",
      models: [
        { model: "gemini-4-neon", efforts: ["low", "high"] },
        { model: "gemini-4-flash", efforts: [] },
      ],
    },
  ];

  /** The option key of a model, read from the rendered option under its named optgroup. */
  function keyOf(select: HTMLSelectElement, group: string, model: string): string {
    const optgroup = [...select.querySelectorAll("optgroup")].find((node) => node.label === group);
    const option = [...(optgroup?.querySelectorAll("option") ?? [])].find(
      (node) => node.textContent === model,
    );
    if (option === undefined) throw new Error(`no ${model} under ${group}`);
    return option.value;
  }

  function harnessPicker(
    mode: "selects" | "dialog",
    overrides: Partial<ChatModelPicker> = {},
  ): ChatModelPicker {
    return {
      harnesses,
      value: { harness: "claude-code", model: "opus", effort: "high" },
      onChange: vi.fn(),
      mode,
      ...overrides,
    };
  }

  /** The Model select: inline in selects mode, inside the popover in dialog mode. */
  function openModelSelect(mode: "selects" | "dialog"): HTMLSelectElement {
    if (mode === "dialog") {
      fireEvent.click(screen.getByRole("button", { name: /^Model and effort:/ }));
    }
    return screen.getByLabelText("Model") as HTMLSelectElement;
  }

  it.each(["selects", "dialog"] as const)(
    "TC1 (%s): draws one optgroup per harness, the picked model and its own efforts",
    (mode) => {
      render(<Chat events={[]} modelPicker={harnessPicker(mode)} />);
      const model = openModelSelect(mode);
      expect([...model.querySelectorAll("optgroup")].map((node) => node.label)).toEqual([
        "Claude Code",
        "agy",
      ]);
      expect(model.value).toBe(keyOf(model, "Claude Code", "opus"));
      const effort = screen.getByLabelText("Effort") as HTMLSelectElement;
      expect([...effort.options].map((option) => option.value)).toEqual(effortsAll);
      expect(effort.value).toBe("high");
    },
  );

  it("TC2 (selects): a model pick keeps a listed effort, else takes the first, else none", () => {
    const onChange = vi.fn();
    const pickFrom = (value: ChatModelChoice, group: string, model: string) => {
      const { unmount } = render(
        <Chat events={[]} modelPicker={harnessPicker("selects", { onChange, value })} />,
      );
      const select = screen.getByLabelText("Model") as HTMLSelectElement;
      fireEvent.change(select, { target: { value: keyOf(select, group, model) } });
      unmount();
    };
    pickFrom({ harness: "claude-code", model: "opus", effort: "high" }, "agy", "gemini-4-neon");
    expect(onChange).toHaveBeenLastCalledWith({ harness: "agy", model: "gemini-4-neon", effort: "high" });
    pickFrom({ harness: "claude-code", model: "opus", effort: "max" }, "agy", "gemini-4-neon");
    expect(onChange).toHaveBeenLastCalledWith({ harness: "agy", model: "gemini-4-neon", effort: "low" });
    pickFrom({ harness: "claude-code", model: "opus", effort: "high" }, "agy", "gemini-4-flash");
    expect(onChange).toHaveBeenLastCalledWith({ harness: "agy", model: "gemini-4-flash", effort: "" });
  });

  it.each(["selects", "dialog"] as const)(
    "TC3 (%s): a model with no efforts draws no Effort select",
    (mode) => {
      render(
        <Chat
          events={[]}
          modelPicker={harnessPicker(mode, {
            value: { harness: "agy", model: "gemini-4-flash", effort: "" },
          })}
        />,
      );
      openModelSelect(mode);
      expect(screen.queryByLabelText("Effort")).toBeNull();
    },
  );

  it("TC4 (dialog): the button, its label and the Now line name the harness", () => {
    render(<Chat events={[]} modelPicker={harnessPicker("dialog")} />);
    const button = screen.getByRole("button", { name: "Model and effort: Claude Code · opus · high. Change" });
    expect(button.textContent).toBe("Claude Code · opus · high");
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Change model for this chat" });
    expect(dialog.textContent).toContain("Now: Claude Code · opus · high. Applies from your next message.");
  });

  it("TC5 (dialog): a model change warns and confirms; an effort-only change notes and offers Use <effort>", () => {
    const onChange = vi.fn();
    render(<Chat events={[]} modelPicker={harnessPicker("dialog", { onChange })} />);
    fireEvent.click(screen.getByRole("button", { name: /^Model and effort:/ }));
    const model = screen.getByLabelText("Model") as HTMLSelectElement;
    fireEvent.change(model, { target: { value: keyOf(model, "agy", "gemini-4-neon") } });
    expect(screen.getByRole("alert").textContent).toContain("A model switch drops the cache.");
    const confirm = screen.getByRole("button", { name: "Switch to gemini-4-neon" });
    fireEvent.click(confirm);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ harness: "agy", model: "gemini-4-neon", effort: "high" });
    fireEvent.click(screen.getByRole("button", { name: /^Model and effort:/ }));
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "max" } });
    expect(screen.getByRole("status").textContent).toContain("An effort change keeps the cache.");
    expect(screen.getByRole("button", { name: "Use max effort" })).toBeTruthy();
  });

  it("TC6 (selects): a value without harness picks the first group listing its model", () => {
    const onChange = vi.fn();
    render(
      <Chat
        events={[]}
        modelPicker={harnessPicker("selects", { onChange, value: { model: "opus", effort: "high" } })}
      />,
    );
    const model = screen.getByLabelText("Model") as HTMLSelectElement;
    expect(model.value).toBe(keyOf(model, "Claude Code", "opus"));
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "max" } });
    expect(onChange).toHaveBeenCalledWith({ harness: "claude-code", model: "opus", effort: "max" });
  });

  it("TC6 (dialog): a value without harness confirms with its group's harness", () => {
    const onChange = vi.fn();
    render(
      <Chat
        events={[]}
        modelPicker={harnessPicker("dialog", { onChange, value: { model: "opus", effort: "high" } })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Model and effort:/ }));
    fireEvent.change(screen.getByLabelText("Effort"), { target: { value: "max" } });
    fireEvent.click(screen.getByRole("button", { name: "Use max effort" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ harness: "claude-code", model: "opus", effort: "max" });
  });

  it("TC5b (dialog): a harness-only switch of a shared model name counts as a model change", () => {
    const onChange = vi.fn();
    const sharedHarnesses: ChatHarnessGroup[] = [
      {
        harness: "claude-code",
        label: "Claude Code",
        models: [{ model: "opus", efforts: ["low", "high"] }],
      },
      {
        harness: "other",
        label: "Other",
        models: [{ model: "opus", efforts: ["low", "high"] }],
      },
    ];
    render(
      <Chat
        events={[]}
        modelPicker={harnessPicker("dialog", {
          onChange,
          harnesses: sharedHarnesses,
          value: { harness: "claude-code", model: "opus", effort: "high" },
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Model and effort:/ }));
    const model = screen.getByLabelText("Model") as HTMLSelectElement;
    fireEvent.change(model, { target: { value: keyOf(model, "Other", "opus") } });
    expect(screen.getByRole("alert").textContent).toContain("A model switch drops the cache.");
    fireEvent.click(screen.getByRole("button", { name: "Switch to opus" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ harness: "other", model: "opus", effort: "high" });
  });
});

describe("Thread chatTotal", () => {
  it("shows the model and the cost to two decimals, with its title", () => {
    render(<Chat events={[]} chatTotal={{ model: "opus", costUsd: 1.416 }} />);
    const total = document.querySelector(".chat-total");
    expect(total?.textContent).toBe("opus · $1.42");
    expect(total?.getAttribute("title")).toBe("Total cost of this chat so far");
  });

  it("places the line before the viewport, so it does not scroll away", () => {
    render(<Chat events={[]} chatTotal={{ model: "opus", costUsd: 1 }} />);
    const root = document.querySelector(".chat-thread");
    expect(root?.firstElementChild?.classList.contains("chat-total")).toBe(true);
    expect(root?.children[1]?.classList.contains("chat-viewport")).toBe(true);
  });

  it("updates the text when the app passes new values", () => {
    const { rerender } = render(<Chat events={[]} chatTotal={{ model: "opus", costUsd: 1 }} />);
    rerender(<Chat events={[]} chatTotal={{ model: "opus", costUsd: 2.5 }} />);
    expect(document.querySelector(".chat-total")?.textContent).toBe("opus · $2.50");
  });

  it("shows with readOnly and while restoring", () => {
    const { unmount } = render(
      <Chat events={[]} readOnly chatTotal={{ model: "opus", costUsd: 1 }} />,
    );
    expect(document.querySelector(".chat-total")).not.toBeNull();
    unmount();
    render(<Chat events={[]} restoring chatTotal={{ model: "opus", costUsd: 1 }} />);
    expect(document.querySelector(".chat-total")).not.toBeNull();
  });
});

describe("formatChatTotal", () => {
  it("TC1: joins model, effort, tokens and cost with the middle dot", () => {
    expect(
      formatChatTotal({ model: "Opus", effort: "high", tokens: 48200, costUsd: 0.84 }),
    ).toBe("Opus · high effort · 48.2k tokens · $0.84");
  });

  it("TC2: shows the model and the cost only when effort and tokens are unset", () => {
    expect(formatChatTotal({ model: "opus", costUsd: 1.42 })).toBe("opus · $1.42");
  });

  it("TC3: leaves out an empty effort", () => {
    expect(formatChatTotal({ model: "opus", effort: "", costUsd: 1 })).toBe("opus · $1.00");
  });

  it("TC4: shows tokens below 1,000 as an integer, singular for one", () => {
    const at = (tokens: number) => formatChatTotal({ model: "m", costUsd: 0, tokens });
    expect(at(0)).toBe("m · 0 tokens · $0.00");
    expect(at(1)).toBe("m · 1 token · $0.00");
    expect(at(950)).toBe("m · 950 tokens · $0.00");
  });

  it("TC5 to TC8: shows thousands and millions with one decimal, a trailing .0 dropped", () => {
    const tokens = (n: number) => formatChatTotal({ model: "m", costUsd: 0, tokens: n });
    expect(tokens(6000)).toBe("m · 6k tokens · $0.00");
    expect(tokens(48200)).toBe("m · 48.2k tokens · $0.00");
    expect(tokens(999949)).toBe("m · 999.9k tokens · $0.00");
    expect(tokens(999950)).toBe("m · 1M tokens · $0.00");
    expect(tokens(1200000)).toBe("m · 1.2M tokens · $0.00");
  });

  it("TC9: shows a zero cost with two decimals", () => {
    expect(formatChatTotal({ model: "opus", costUsd: 0 })).toBe("opus · $0.00");
  });
});

describe("Thread chatTotal with effort and tokens", () => {
  it("draws the formatted line", () => {
    render(
      <Chat
        events={[]}
        chatTotal={{ model: "Opus", effort: "high", tokens: 48200, costUsd: 0.84 }}
      />,
    );
    expect(document.querySelector(".chat-total")?.textContent).toBe(
      "Opus · high effort · 48.2k tokens · $0.84",
    );
  });
});

describe("Thread items panel placement", () => {
  const SIDE_PANEL: ToolItemsPanelConfig = { ...SCOPE_PANEL, placement: "side" };

  it("side: the root is a row, the main column holds the viewport and composer, and the aside follows", () => {
    render(<Chat events={[]} initialMessages={SCOPE_TRANSCRIPT} itemsPanel={SIDE_PANEL} />);
    const root = document.querySelector(".chat-thread");
    expect(root?.classList.contains("flex-row")).toBe(true);
    expect(root?.classList.contains("flex-col")).toBe(false);
    const main = root?.firstElementChild;
    expect(main?.classList.contains("chat-thread-main")).toBe(true);
    expect(main?.querySelector(".chat-viewport")).not.toBeNull();
    expect(main?.querySelector(".chat-composer")).not.toBeNull();
    expect(root?.lastElementChild?.tagName).toBe("ASIDE");
    expect(root?.lastElementChild?.classList.contains("chat-items-side")).toBe(true);
    expect(main?.querySelector(".chat-items-panel")).toBeNull();
  });

  it("top and unset: the root is a column with no main wrapper and the strip stays above the viewport", () => {
    const { unmount } = render(
      <Chat events={[]} initialMessages={SCOPE_TRANSCRIPT} itemsPanel={SCOPE_PANEL} />,
    );
    let root = document.querySelector(".chat-thread");
    expect(root?.classList.contains("flex-col")).toBe(true);
    expect(root?.classList.contains("flex-row")).toBe(false);
    expect(document.querySelector(".chat-thread-main")).toBeNull();
    expect(root?.children[0]?.tagName).toBe("SECTION");
    expect(root?.children[1]?.classList.contains("chat-viewport")).toBe(true);
    unmount();

    render(
      <Chat
        events={[]}
        initialMessages={SCOPE_TRANSCRIPT}
        itemsPanel={{ ...SCOPE_PANEL, placement: "top" }}
      />,
    );
    root = document.querySelector(".chat-thread");
    expect(root?.classList.contains("flex-col")).toBe(true);
    expect(document.querySelector(".chat-thread-main")).toBeNull();
    expect(document.querySelector("aside")).toBeNull();
  });

  it("side: no panel while restoring, and the main column still wraps the composer", () => {
    render(
      <Chat events={[]} restoring initialMessages={SCOPE_TRANSCRIPT} itemsPanel={SIDE_PANEL} />,
    );
    expect(document.querySelector("aside")).toBeNull();
    expect(document.querySelector(".chat-thread-main")).not.toBeNull();
  });
});

describe("Thread emptyTemplate", () => {
  const TEMPLATE = "Name the note.\nSay what it is for.";

  it("replaces the icon and the empty text with the template", () => {
    render(<Chat events={[]} emptyTemplate={TEMPLATE} />);
    const template = document.querySelector(".chat-empty-template");
    expect(template?.textContent).toBe(TEMPLATE);
    expect(document.querySelector(".chat-empty")).toBeNull();
    expect(screen.queryByText("Send a message to start.")).toBeNull();
  });

  it("goes after the first message", async () => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} emptyTemplate={TEMPLATE} />);
    expect(document.querySelector(".chat-empty-template")).not.toBeNull();
    send();
    expect(await screen.findByText("Reply.")).toBeTruthy();
    expect(document.querySelector(".chat-empty-template")).toBeNull();
  });

  it("is not drawn while restoring or while a starting turn shows", () => {
    const { unmount } = render(<Chat events={[]} restoring emptyTemplate={TEMPLATE} />);
    expect(document.querySelector(".chat-empty-template")).toBeNull();
    unmount();
    render(<Chat events={[]} startingTurn emptyTemplate={TEMPLATE} />);
    expect(document.querySelector(".chat-empty-template")).toBeNull();
  });

  it("keeps the default empty state for an empty string", () => {
    render(<Chat events={[]} emptyTemplate="" />);
    expect(document.querySelector(".chat-empty-template")).toBeNull();
    expect(screen.getByText("Send a message to start.")).toBeTruthy();
  });
});

describe("Thread optional features unset", () => {
  it("renders no select, no chat total and no empty template by default", () => {
    render(<Chat events={[]} />);
    expect(document.querySelector("select")).toBeNull();
    expect(document.querySelector(".chat-total")).toBeNull();
    expect(document.querySelector(".chat-empty-template")).toBeNull();
  });

  it.each([
    ["unset", {}],
    ["false", { integratedComposer: false }],
  ])("draws no integrated box or bar with integratedComposer %s", (_name, props) => {
    render(<Chat events={[]} {...props} />);
    expect(document.querySelector(".chat-composer-box")).toBeNull();
    expect(document.querySelector(".chat-composer-bar")).toBeNull();
    const sendButton = screen.getByRole("button", { name: "Send" });
    expect(sendButton.querySelector("svg")).not.toBeNull();
  });

  it.each([
    ["unset", {}],
    ["false", { contentMeasure: false }],
    ["0", { contentMeasure: 0 }],
  ])("draws no content measure column with contentMeasure %s", (_name, props) => {
    render(<Chat events={[]} {...props} />);
    expect(document.querySelector(".chat-thread-inner")).toBeNull();
    expect(document.querySelector(".chat-composer-column")).toBeNull();
  });
});

/**
 * A fake fetch whose reply is pushed by the test, one batch at a time. The reply stays open until
 * `end` is called, as a turn still running does.
 */
function steppedFetch() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  const fetchReply = (async () => new Response(stream, { status: 200 })) as unknown as typeof globalThis.fetch;
  const push = (...events: object[]) =>
    controller.enqueue(
      new TextEncoder().encode(events.map((event) => `${JSON.stringify(event)}\n`).join("")),
    );
  return { fetch: fetchReply, push, end: () => controller.close() };
}

/** A chat over a given fetch, for the cases that push their reply in steps. */
function ChatWithFetch({
  fetch,
  initialMessages,
  ...thread
}: { readonly fetch: typeof globalThis.fetch; readonly initialMessages?: ThreadMessageLike[] } & ComponentProps<typeof Thread>) {
  const adapter = createChatAdapter({
    endpoint: () => "/api/chat",
    body: (request) => request,
    session: { load: () => null, save: () => {} },
    fetch,
  });
  const runtime = useLocalRuntime(adapter, { initialMessages });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread {...thread} />
    </AssistantRuntimeProvider>
  );
}

const SCOPE_PANEL: ToolItemsPanelConfig = {
  toolName: "Scope",
  title: "Scope",
  statusLabels: { in_scope: "In scope", deferred: "Later" },
};
const SCOPE_FIRST = { items: [{ title: "Search", status: "in_scope" }] };
const SCOPE_SECOND = { items: [{ title: "Export", status: "deferred", note: "Phase 2" }] };
const TODO_PANEL: ToolItemsPanelConfig = {
  toolName: "TodoWrite",
  title: "Todos",
  toItems: todoWriteItems,
};
const TODO_INPUT = {
  todos: [
    { content: "Write tests", status: "in_progress", activeForm: "Writing tests" },
    { content: "Ship", status: "pending", activeForm: "Shipping" },
  ],
};
const SCOPE_TRANSCRIPT = transcriptToThreadMessages([
  {
    role: "assistant",
    parts: [{ type: "tool", id: "t1", name: "Scope", isError: false, input: SCOPE_FIRST }],
  },
]);

describe("Thread itemsPanel", () => {
  it("TC1: a live reply shows the first list, then the newer one while the run is still going", async () => {
    const reply = steppedFetch();
    render(<ChatWithFetch fetch={reply.fetch} itemsPanel={SCOPE_PANEL} />);

    send();
    reply.push({ type: "tool", id: "t1", name: "Scope", input: SCOPE_FIRST });
    expect(await screen.findByText("Search")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();

    reply.push(
      { type: "tool_result", id: "t1", isError: false },
      { type: "tool", id: "t2", name: "Scope", input: SCOPE_SECOND },
    );
    expect(await screen.findByText("Export")).toBeTruthy();
    expect(screen.queryByText("Search")).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();

    reply.push(DONE);
    reply.end();
  });

  it("TC2: an imported transcript shows the same list as the live reply", () => {
    render(
      <Chat events={[]} initialMessages={SCOPE_TRANSCRIPT} itemsPanel={SCOPE_PANEL} />,
    );

    expect(screen.getByText("Search")).toBeTruthy();
    expect(screen.getByText("In scope")).toBeTruthy();
    expect(document.querySelector('[data-status="in_scope"]')).not.toBeNull();
  });

  it("TC3: the TodoWrite mapping shows the todo rows with their labels and the active note", async () => {
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "TodoWrite", input: TODO_INPUT },
          { type: "tool_result", id: "t1", isError: false },
          DONE,
        ]}
        itemsPanel={TODO_PANEL}
      />,
    );

    send();

    expect(await screen.findByText("Ship")).toBeTruthy();
    expect(screen.getByText("Write tests")).toBeTruthy();
    expect(screen.getByText("Writing tests")).toBeTruthy();
    expect(document.querySelector('[data-status="in_progress"]')).not.toBeNull();
    expect(document.querySelector('[data-status="pending"]')?.textContent).not.toContain("Shipping");
  });

  it("TC4: collapsing the panel keeps the messages and the composer visible", async () => {
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Scope", input: SCOPE_FIRST },
          { type: "tool_result", id: "t1", isError: false },
          { type: "text", text: "Reply." },
          DONE,
        ]}
        itemsPanel={SCOPE_PANEL}
      />,
    );

    send();
    expect(await screen.findByText("Reply.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Scope/ }));

    expect(document.body.contains(screen.getByText("Reply."))).toBe(true);
    expect(document.body.contains(screen.getByLabelText("Message"))).toBe(true);
    expect(screen.queryByText("Search")).toBeNull();
  });

  it("TC5: a Thread without itemsPanel renders no panel for the same call", async () => {
    render(
      <Chat
        events={[
          { type: "tool", id: "t1", name: "Scope", input: SCOPE_FIRST },
          { type: "tool_result", id: "t1", isError: false },
          DONE,
        ]}
      />,
    );

    send();
    await waitFor(() =>
      expect(document.querySelector('.chat-tool[data-status="done"]')).not.toBeNull(),
    );
    expect(document.querySelector(".chat-items-panel")).toBeNull();
    expect(screen.queryByText("Search")).toBeNull();
  });

  it("TC6: no panel while restoring, even with a matching call", () => {
    render(
      <Chat events={[]} restoring initialMessages={SCOPE_TRANSCRIPT} itemsPanel={SCOPE_PANEL} />,
    );

    expect(document.querySelector(".chat-items-panel")).toBeNull();
    expect(screen.queryByText("Search")).toBeNull();
  });
});

/**
 * A fake fetch whose reply stays open until the test calls `finish`, which ends it as a normal
 * reply, or `fail`, which ends it with a stream error. Stop aborts it, as with the other fakes.
 */
function controlledFetch(events: object[]) {
  const encoder = new TextEncoder();
  const reply = encoder.encode(events.map((event) => `${JSON.stringify(event)}\n`).join(""));
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const transport = (async (_url: string, init?: RequestInit) => {
    const stream = new ReadableStream<Uint8Array>({
      start(current) {
        controller = current;
        current.enqueue(reply);
        init?.signal?.addEventListener("abort", () =>
          current.error(new DOMException("Aborted", "AbortError")),
        );
      },
    });
    return new Response(stream, { status: 200 });
  }) as unknown as typeof fetch;
  return {
    transport,
    finish: () => {
      controller.enqueue(encoder.encode(`${JSON.stringify(DONE)}\n`));
      controller.close();
    },
    fail: () => controller.error(new Error("stream broke")),
  };
}

/** A chat with its own fetch, for a reply the test ends. The other props go to the Thread. */
function QueueChat({
  transport,
  ...thread
}: { readonly transport: typeof fetch } & ComponentProps<typeof Thread>) {
  const adapter = createChatAdapter({
    endpoint: () => "/api/chat",
    body: (request) => request,
    session: { load: () => null, save: () => {} },
    fetch: transport,
  });
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread {...thread} />
    </AssistantRuntimeProvider>
  );
}

/** The texts of the queued rows, oldest first. */
function queuedRows(): string[] {
  return Array.from(document.querySelectorAll(".chat-queue-item")).map(
    (row) => row.children[1]?.textContent ?? "",
  );
}

/** The composer's text. */
function composerText(): string {
  return (screen.getByLabelText("Message") as HTMLTextAreaElement).value;
}

/** Types into the composer and presses a key on it. */
function typeAndKey(text: string, key: string, init: KeyboardEventInit = {}) {
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: text } });
  fireEvent.keyDown(screen.getByLabelText("Message"), { key, ...init });
}

/** Starts a reply that stays open, with the queue on or off, and waits for Stop. */
async function startHangingRun(thread: Partial<ChatProps> = {}) {
  const onStop = thread.onStop ?? vi.fn();
  const view = render(<Chat events={[]} hang messageQueue onStop={onStop} {...thread} />);
  send("First");
  await screen.findByRole("button", { name: "Stop" });
  return { view, onStop };
}

describe("Thread message queue off", () => {
  it("shows no Queue button, no rows and the 0.5.0 helper during a run", async () => {
    render(<Chat events={[]} hang />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    expect(screen.queryByRole("button", { name: "Queue" })).toBeNull();
    expect(document.querySelector(".chat-queue")).toBeNull();
    expect(document.querySelector(".chat-composer-hint")?.textContent).toBe(
      "Shift+Enter to send. Enter adds a new line.",
    );
  });

  it("sends nothing on Shift+Enter during a run, and keeps the text", async () => {
    render(<Chat events={[]} hang />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    typeAndKey("Second", "Enter", { shiftKey: true });
    expect(composerText()).toBe("Second");
    expect(queuedRows()).toEqual([]);
  });

  it("does not call onStop on Escape during a run", async () => {
    const onStop = vi.fn();
    render(<Chat events={[]} hang onStop={onStop} />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Escape" });
    expect(onStop).not.toHaveBeenCalled();
  });
});

describe("Thread message queue in memory, during a run", () => {
  it("queues the text on Shift+Enter and clears the composer", async () => {
    await startHangingRun({ messageQueue: true });
    typeAndKey("hi", "Enter", { shiftKey: true });
    expect(queuedRows()).toEqual(["hi"]);
    expect(composerText()).toBe("");
  });

  it("queues the text with the Queue button and clears the composer", async () => {
    await startHangingRun({ messageQueue: true });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hi" } });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(screen.getByRole("button", { name: "Queue" }));
    expect(queuedRows()).toEqual(["hi"]);
    expect(composerText()).toBe("");
  });

  it("queues nothing for empty or whitespace text", async () => {
    await startHangingRun({ messageQueue: true });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Queue" }));
    expect(queuedRows()).toEqual([]);
  });

  it("adds a line on Enter and queues nothing", async () => {
    await startHangingRun({ messageQueue: true });
    typeAndKey("hi", "Enter");
    expect(queuedRows()).toEqual([]);
    expect(composerText()).toBe("hi");
  });

  it("puts the text back in the composer on Edit and removes the row", async () => {
    await startHangingRun({ messageQueue: true });
    typeAndKey("one", "Enter", { shiftKey: true });
    typeAndKey("two", "Enter", { shiftKey: true });
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]!);
    expect(composerText()).toBe("one");
    expect(queuedRows()).toEqual(["two"]);
  });

  it("moves the last queued text back on ArrowUp into an empty composer", async () => {
    await startHangingRun({ messageQueue: true });
    typeAndKey("one", "Enter", { shiftKey: true });
    typeAndKey("two", "Enter", { shiftKey: true });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "ArrowUp" });
    expect(composerText()).toBe("two");
    expect(queuedRows()).toEqual(["one"]);
  });

  it("leaves the queue alone on ArrowUp while the composer has text", async () => {
    await startHangingRun({ messageQueue: true });
    typeAndKey("one", "Enter", { shiftKey: true });
    typeAndKey("draft", "ArrowUp");
    expect(composerText()).toBe("draft");
    expect(queuedRows()).toEqual(["one"]);
  });

  it("removes a row on Remove and keeps the composer text", async () => {
    await startHangingRun({ messageQueue: true });
    typeAndKey("one", "Enter", { shiftKey: true });
    typeAndKey("typed", "Enter");
    fireEvent.click(screen.getByRole("button", { name: "Remove queued message" }));
    expect(queuedRows()).toEqual([]);
    expect(composerText()).toBe("typed");
  });

  it("shows the one-message note for one row and the many-message note for two", async () => {
    await startHangingRun({ messageQueue: true });
    typeAndKey("one", "Enter", { shiftKey: true });
    expect(document.querySelector(".chat-queue-note")?.textContent).toBe(
      "Sends when this reply ends.",
    );
    typeAndKey("two", "Enter", { shiftKey: true });
    expect(document.querySelector(".chat-queue-note")?.textContent).toBe(
      "Sends as one message when this reply ends.",
    );
  });

  it("shows the running placeholder and helper line", async () => {
    await startHangingRun({ messageQueue: true });
    expect(screen.getByLabelText("Message").getAttribute("placeholder")).toBe(
      "Type your next message. It waits until this reply ends.",
    );
    expect(document.querySelector(".chat-composer-hint")?.textContent).toBe(
      "Shift+Enter queues · Esc stops · ↑ edits the last queued",
    );
  });
});

describe("Thread message queue flush when a reply ends", () => {
  it("sends two queued texts as one user message joined by a line break, and empties the queue", async () => {
    const reply = controlledFetch([{ type: "text", text: "Reply." }]);
    render(<QueueChat transport={reply.transport} messageQueue />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    typeAndKey("a", "Enter", { shiftKey: true });
    typeAndKey("b", "Enter", { shiftKey: true });
    reply.finish();
    await waitFor(() =>
      expect(document.querySelectorAll(".chat-message-user")[1]?.textContent).toBe("a\nb"),
    );
    expect(queuedRows()).toEqual([]);
  });

  it("sends nothing when the run ends with no queued text", async () => {
    const reply = controlledFetch([{ type: "text", text: "Reply." }]);
    const { container } = render(<QueueChat transport={reply.transport} messageQueue />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    reply.finish();
    await screen.findByRole("button", { name: "Send" });
    expect(container.querySelectorAll(".chat-message-user")).toHaveLength(1);
  });

  it("keeps text typed during the run in the composer after the flush", async () => {
    const reply = controlledFetch([{ type: "text", text: "Reply." }]);
    render(<QueueChat transport={reply.transport} messageQueue />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    typeAndKey("queued", "Enter", { shiftKey: true });
    typeAndKey("typed", "Enter");
    reply.finish();
    await waitFor(() => expect(document.querySelectorAll(".chat-message-user")).toHaveLength(2));
    expect(composerText()).toBe("typed");
  });

  it("still flushes when the run ends with an error", async () => {
    const reply = controlledFetch([{ type: "text", text: "Partial" }]);
    render(<QueueChat transport={reply.transport} messageQueue />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    typeAndKey("after error", "Enter", { shiftKey: true });
    reply.fail();
    await waitFor(() =>
      expect(document.querySelectorAll(".chat-message-user")[1]?.textContent).toBe("after error"),
    );
  });

  it("keeps the queue and sends nothing when the thread is reset during the run", async () => {
    function ResetButton() {
      const aui = useAui();
      return (
        <button type="button" onClick={() => aui.thread.reset()}>
          Reset thread
        </button>
      );
    }
    const onStop = vi.fn();
    const { container } = render(
      <Chat events={[]} hang messageQueue composerHeader={<ResetButton />} onStop={onStop} />,
    );
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    typeAndKey("kept", "Enter", { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Reset thread" }));
    await waitFor(() => expect(container.querySelectorAll(".chat-message-user")).toHaveLength(0));
    expect(queuedRows()).toEqual(["kept"]);
  });

  it("sends a message sent in the tick the run ends first, keeps the queue, and flushes after that run (R1)", async () => {
    // Sends the text from the store's change callback, as the run flips to idle.
    function SendAtRunEnd({ text }: { readonly text: string }) {
      const aui = useAui();
      const sent = useRef(false);
      useEffect(() => {
        let running = aui.thread.getState().isRunning === true;
        return aui.subscribe(() => {
          const now = aui.thread.getState().isRunning === true;
          if (now === running) return;
          running = now;
          if (now || sent.current) return;
          sent.current = true;
          aui.composer.setText(text);
          aui.composer.send();
        });
      }, [aui, text]);
      return null;
    }
    const first = controlledFetch([{ type: "text", text: "Reply one." }]);
    const second = controlledFetch([{ type: "text", text: "Reply two." }]);
    let runs = 0;
    const transport = ((url: string, init?: RequestInit) =>
      (runs++ === 0 ? first : second).transport(url, init)) as unknown as typeof fetch;
    render(
      <QueueChat transport={transport} messageQueue footer={<SendAtRunEnd text="Next" />} />,
    );
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    typeAndKey("one", "Enter", { shiftKey: true });
    typeAndKey("two", "Enter", { shiftKey: true });
    first.finish();
    await waitFor(() =>
      expect(document.querySelectorAll(".chat-message-user")[1]?.textContent).toBe("Next"),
    );
    expect(document.querySelectorAll(".chat-message-user")).toHaveLength(2);
    expect(queuedRows()).toEqual(["one", "two"]);
    second.finish();
    await waitFor(() =>
      expect(document.querySelectorAll(".chat-message-user")[2]?.textContent).toBe("one\ntwo"),
    );
    expect(queuedRows()).toEqual([]);
  });
});

describe("Thread message queue Stop and Escape", () => {
  it("puts the queued texts before the typed text on Stop, sends nothing, and stops once", async () => {
    const { onStop } = await startHangingRun({ messageQueue: true });
    typeAndKey("a", "Enter", { shiftKey: true });
    typeAndKey("b", "Enter", { shiftKey: true });
    typeAndKey("c", "Enter");
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(composerText()).toBe("a\nb\nc");
    expect(queuedRows()).toEqual([]);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(".chat-message-user")).toHaveLength(1);
  });

  it("does the same on Escape, and cancels the run once", async () => {
    const { onStop } = await startHangingRun({ messageQueue: true });
    typeAndKey("a", "Enter", { shiftKey: true });
    typeAndKey("c", "Enter");
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Escape" });
    expect(composerText()).toBe("a\nc");
    expect(queuedRows()).toEqual([]);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
    expect(document.querySelectorAll(".chat-message-user")).toHaveLength(1);
  });

  it("calls onStop on Stop with no queued text and leaves the composer unchanged", async () => {
    const { onStop } = await startHangingRun({ messageQueue: true });
    typeAndKey("typed", "Enter");
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(composerText()).toBe("typed");
  });

  it("ignores a Stop click within the guard window, and keeps the queue", async () => {
    const { onStop } = await startHangingRun({ messageQueue: true });
    typeAndKey("kept", "Enter", { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).not.toHaveBeenCalled();
    expect(queuedRows()).toEqual(["kept"]);
  });

  it("does not send the queue when the run ends after a Stop", async () => {
    const reply = controlledFetch([{ type: "text", text: "Reply." }]);
    const onStop = vi.fn();
    render(<QueueChat transport={reply.transport} messageQueue onStop={onStop} />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    typeAndKey("a", "Enter", { shiftKey: true });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await screen.findByRole("button", { name: "Send" });
    expect(document.querySelectorAll(".chat-message-user")).toHaveLength(1);
    expect(composerText()).toBe("a");
  });
});

describe("Thread message queue as an app queue", () => {
  function appQueue(overrides: Partial<ChatMessageQueue> = {}) {
    return {
      items: [],
      onAdd: vi.fn(),
      onEdit: vi.fn(),
      onRemove: vi.fn(),
      onFlush: vi.fn(),
      ...overrides,
    } satisfies ChatMessageQueue;
  }

  it("calls onAdd on Queue and draws only the items it is given", async () => {
    const queue = appQueue({ items: [{ id: "srv-1", text: "from server" }] });
    await startHangingRun({ messageQueue: queue });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "x" } });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(screen.getByRole("button", { name: "Queue" }));
    expect(queue.onAdd).toHaveBeenCalledWith("x");
    expect(queuedRows()).toEqual(["from server"]);
  });

  it("puts the text in the composer and calls onEdit on Edit", async () => {
    const queue = appQueue({ items: [{ id: "q1", text: "held" }] });
    await startHangingRun({ messageQueue: queue });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(composerText()).toBe("held");
    expect(queue.onEdit).toHaveBeenCalledWith("q1");
  });

  it("calls onRemove on Remove", async () => {
    const queue = appQueue({ items: [{ id: "q2", text: "gone" }] });
    await startHangingRun({ messageQueue: queue });
    fireEvent.click(screen.getByRole("button", { name: "Remove queued message" }));
    expect(queue.onRemove).toHaveBeenCalledWith("q2");
  });

  it("calls onFlush and then sends the joined items when the run ends", async () => {
    const reply = controlledFetch([{ type: "text", text: "Reply." }]);
    const queue = appQueue({
      items: [
        { id: "q1", text: "one" },
        { id: "q2", text: "two" },
      ],
    });
    render(<QueueChat transport={reply.transport} messageQueue={queue} />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    reply.finish();
    await waitFor(() => expect(queue.onFlush).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(document.querySelectorAll(".chat-message-user")[1]?.textContent).toBe("one\ntwo"),
    );
  });

  it("shows the reason of a rejected onAdd, and puts the text back", async () => {
    const queue = appQueue({ onAdd: () => Promise.reject(new Error("boom")) });
    await startHangingRun({ messageQueue: queue });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "keep me" } });
    moveClockPast(GUARD_MS + 100);
    fireEvent.click(screen.getByRole("button", { name: "Queue" }));
    expect((await screen.findByRole("alert")).textContent).toBe("boom");
    await waitFor(() => expect(composerText()).toBe("keep me"));
  });

  it("sends nothing and shows the reason when onFlush rejects", async () => {
    const reply = controlledFetch([{ type: "text", text: "Reply." }]);
    const queue = appQueue({
      items: [{ id: "q1", text: "held" }],
      onFlush: () => Promise.reject(new Error("flush failed")),
    });
    render(<QueueChat transport={reply.transport} messageQueue={queue} />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    reply.finish();
    expect((await screen.findByRole("alert")).textContent).toBe("flush failed");
    expect(document.querySelectorAll(".chat-message-user")).toHaveLength(1);
  });

  it("puts the texts back in the composer when a new reply starts during a slow onFlush (R1)", async () => {
    const reply = controlledFetch([{ type: "text", text: "Reply." }]);
    const flush = pendingAction();
    const queue = appQueue({
      items: [
        { id: "q1", text: "one" },
        { id: "q2", text: "two" },
      ],
      onFlush: vi.fn(() => flush.promise),
    });
    render(<QueueChat transport={reply.transport} messageQueue={queue} />);
    send("First");
    await screen.findByRole("button", { name: "Stop" });
    reply.finish();
    await waitFor(() => expect(queue.onFlush).toHaveBeenCalledTimes(1));
    moveClockPast(GUARD_MS + 100);
    send("Next");
    await screen.findByRole("button", { name: "Stop" });
    flush.resolve();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "A reply started before the queue was sent. The queued text is back in the composer.",
    );
    expect(composerText()).toBe("one\ntwo");
    expect(document.querySelectorAll(".chat-message-user")).toHaveLength(2);
  });

  it("draws the rows while no run is active", () => {
    const queue = appQueue({ items: [{ id: "q1", text: "waiting" }] });
    render(<Chat events={[]} messageQueue={queue} />);
    expect(queuedRows()).toEqual(["waiting"]);
  });
});

describe("useThreadComposerInput submit", () => {
  function SubmitInput() {
    const { hintId, submit } = useThreadComposerInput();
    return (
      <>
        <ComposerPrimitive.Input aria-label="App input" aria-describedby={hintId} />
        <button type="button" onClick={submit}>
          Submit
        </button>
      </>
    );
  }

  it("sends when idle", async () => {
    render(<Chat events={[{ type: "text", text: "Reply." }, DONE]} input={<SubmitInput />} />);
    fireEvent.change(screen.getByLabelText("App input"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() =>
      expect(document.querySelector(".chat-message-user")?.textContent).toBe("Hello"),
    );
  });

  it("queues while a run holds the queue on", async () => {
    render(<Chat events={[]} hang messageQueue input={<SubmitInput />} />);
    fireEvent.change(screen.getByLabelText("App input"), { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByRole("button", { name: "Stop" });
    fireEvent.change(screen.getByLabelText("App input"), { target: { value: "Queued" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(queuedRows()).toEqual(["Queued"]);
  });

  it("draws the Queued tag with the warning colour and primary fallback", async () => {
    render(<Chat events={[]} hang messageQueue input={<SubmitInput />} />);
    fireEvent.change(screen.getByLabelText("App input"), { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByRole("button", { name: "Stop" });
    fireEvent.change(screen.getByLabelText("App input"), { target: { value: "Queued" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    const tag = document.querySelector(".chat-queue-item .chat-queue-tag");
    expect(tag).not.toBeNull();
    expect(tag?.classList.contains("text-[color:var(--warning,var(--primary))]")).toBe(true);
    expect(tag?.classList.contains("text-primary")).toBe(false);
  });

  it("does nothing while a run holds the queue off", async () => {
    render(<Chat events={[]} hang input={<SubmitInput />} />);
    fireEvent.change(screen.getByLabelText("App input"), { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByRole("button", { name: "Stop" });
    fireEvent.change(screen.getByLabelText("App input"), { target: { value: "Waiting" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(document.querySelectorAll(".chat-message-user")).toHaveLength(1);
    expect(document.querySelector(".chat-queue")).toBeNull();
    expect((screen.getByLabelText("App input") as HTMLTextAreaElement).value).toBe("Waiting");
  });
});

/** A PNG file of the given size. The bytes past the first are not read. */
function pngFile(name: string, size = 1024): File {
  const file = new File(["x"], name, { type: "image/png" });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

/** The hidden file input the attach button opens. */
function fileInput(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
}

/** Picks files through the hidden file input. */
function pick(files: File[]) {
  fireEvent.change(fileInput(), { target: { files } });
}

/** The alert line of the composer, or null. */
function alertText(): string | null {
  return document.querySelector('[role="alert"]')?.textContent ?? null;
}

/** The preview thumbnails' alt texts, in order. */
function previewNames(): string[] {
  return Array.from(document.querySelectorAll(".chat-attachment img")).map(
    (img) => img.getAttribute("alt") ?? "",
  );
}

describe("Thread attachments", () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let urlCount = 0;

  beforeEach(() => {
    urlCount = 0;
    createObjectURL = vi.fn(() => {
      urlCount += 1;
      return `blob:test/${urlCount}`;
    });
    revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURL as unknown as typeof URL.revokeObjectURL;
  });

  describe("with the attachments prop off (3.1)", () => {
    it("renders no attach button, no previews row and no file input", () => {
      const { container } = render(<Chat events={[]} />);
      expect(container.querySelector(".chat-attach")).toBeNull();
      expect(container.querySelector(".chat-attachments")).toBeNull();
      expect(container.querySelector('input[type="file"]')).toBeNull();
      expect(screen.queryByRole("button", { name: "Attach image" })).toBeNull();
    });

    it("uses the seven new label defaults when the prop is on", async () => {
      const { unmount } = render(<Chat events={[]} attachments withAttachmentAdapter />);
      // attach
      expect(screen.getByRole("button", { name: "Attach image" })).toBeTruthy();
      // attachmentType
      pick([new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })]);
      await waitFor(() =>
        expect(alertText()).toBe("Only PNG, JPEG, GIF and WebP images can be attached."),
      );
      // attachmentSize
      pick([pngFile("huge.png", MAX_ATTACHMENT_BYTES + 1)]);
      await waitFor(() => expect(alertText()).toBe("Each image must be 10 MB or smaller."));
      // four images, then attachmentCount on the fifth
      pick(["a", "b", "c", "d"].map((name) => pngFile(`${name}.png`)));
      await waitFor(() => expect(previewNames()).toHaveLength(4));
      pick([pngFile("e.png")]);
      await waitFor(() => expect(alertText()).toBe("At most 4 images per message."));
      // removeAttachment
      fireEvent.click(screen.getAllByRole("button", { name: "Remove image" })[0]!);
      // attachmentNeedsText
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(alertText()).toBe("Add a message to send with the images.");
      unmount();
      // attachmentQueue: Queue during a run with an image in the composer
      await startHangingRun({ attachments: true, withAttachmentAdapter: true });
      pick([pngFile("queued.png")]);
      await waitFor(() => expect(previewNames()).toHaveLength(1));
      fireEvent.change(screen.getByLabelText("Message"), { target: { value: "next" } });
      moveClockPast(GUARD_MS + 100);
      fireEvent.click(screen.getByRole("button", { name: "Queue" }));
      expect(alertText()).toBe("Images send with your next message, after this reply ends.");
    });

  });

  describe("attach control (3.2)", () => {
    it("TC1: one valid PNG adds one preview and no alert", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick([pngFile("a.png")]);
      await waitFor(() => expect(previewNames()).toEqual(["a.png"]));
      expect(alertText()).toBeNull();
    });

    it("TC2: an SVG file shows the type reason and no preview", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick([new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })]);
      await waitFor(() =>
        expect(alertText()).toBe("Only PNG, JPEG, GIF and WebP images can be attached."),
      );
      expect(previewNames()).toEqual([]);
    });

    it("TC3: a PNG of 10485761 bytes shows the size reason", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick([pngFile("huge.png", MAX_ATTACHMENT_BYTES + 1)]);
      await waitFor(() => expect(alertText()).toBe("Each image must be 10 MB or smaller."));
      expect(previewNames()).toEqual([]);
    });

    it("TC4: a fifth image shows the count reason and four stay", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick(["a", "b", "c", "d"].map((name) => pngFile(`${name}.png`)));
      await waitFor(() => expect(previewNames()).toHaveLength(4));
      pick([pngFile("e.png")]);
      await waitFor(() => expect(alertText()).toBe("At most 4 images per message."));
      expect(previewNames()).toEqual(["a.png", "b.png", "c.png", "d.png"]);
    });

    it("TC5: six files at once add the first four in order and show the count reason", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick(["a", "b", "c", "d", "e", "f"].map((name) => pngFile(`${name}.png`)));
      await waitFor(() => expect(previewNames()).toHaveLength(4));
      expect(previewNames()).toEqual(["a.png", "b.png", "c.png", "d.png"]);
      expect(alertText()).toBe("At most 4 images per message.");
    });

    it("TC6: with four attached the attach button is disabled", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick(["a", "b", "c", "d"].map((name) => pngFile(`${name}.png`)));
      await waitFor(() => expect(previewNames()).toHaveLength(4));
      expect(screen.getByRole("button", { name: "Attach image" }).hasAttribute("disabled")).toBe(
        true,
      );
    });

    it("TC7: with no runtime adapter the runtime's error shows in the alert", async () => {
      render(<Chat events={[]} attachments />);
      pick([pngFile("a.png")]);
      await waitFor(() => expect(alertText()).toBe("Attachments are not supported"));
      expect(previewNames()).toEqual([]);
    });

    it("TC8: the file input accepts the adapter's four types", () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      expect(fileInput().getAttribute("accept")).toBe("image/png,image/jpeg,image/gif,image/webp");
      expect(fileInput().multiple).toBe(true);
    });

    it("TC9: the attach label override replaces the button's aria-label", () => {
      render(
        <Chat events={[]} attachments withAttachmentAdapter labels={{ attach: "Add picture" }} />,
      );
      expect(screen.getByRole("button", { name: "Add picture" })).toBeTruthy();
    });

    it("TC10: a pasted PNG is not added, even with the adapter on", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      fireEvent.paste(screen.getByLabelText("Message"), {
        clipboardData: { files: [pngFile("pasted.png")], items: [], types: ["Files"] },
      });
      // Let an add that wrongly started finish before asserting none exists.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(document.querySelectorAll(".chat-attachment")).toHaveLength(0);
      expect(document.querySelector(".chat-attachments")).toBeNull();
    });
  });

  describe("previews (3.3)", () => {
    it("TC1: two attached give two previews with the file names as alt", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick([pngFile("one.png"), pngFile("two.png")]);
      await waitFor(() => expect(previewNames()).toEqual(["one.png", "two.png"]));
      expect(document.querySelectorAll(".chat-attachment")).toHaveLength(2);
    });

    it("TC2: Remove on the first drops it and leaves the second", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick([pngFile("one.png"), pngFile("two.png")]);
      await waitFor(() => expect(previewNames()).toHaveLength(2));
      fireEvent.click(screen.getAllByRole("button", { name: "Remove image" })[0]!);
      await waitFor(() => expect(previewNames()).toEqual(["two.png"]));
    });

    it("TC3: unmounting a preview revokes its object URL", async () => {
      const { unmount } = render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick([pngFile("one.png")]);
      await waitFor(() => expect(previewNames()).toEqual(["one.png"]));
      unmount();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
    });

    it("TC4: a rerender creates one object URL per attachment, not one per render", async () => {
      const { rerender } = render(<Chat events={[]} attachments withAttachmentAdapter />);
      pick([pngFile("one.png"), pngFile("two.png")]);
      await waitFor(() => expect(previewNames()).toHaveLength(2));
      rerender(<Chat events={[]} attachments withAttachmentAdapter />);
      rerender(<Chat events={[]} attachments withAttachmentAdapter />);
      expect(createObjectURL).toHaveBeenCalledTimes(2);
    });
  });

  describe("send and queue guards (3.4)", () => {
    /** Adds one PNG to the composer and waits for its preview. */
    async function attachOne() {
      pick([pngFile("one.png")]);
      await waitFor(() => expect(previewNames()).toHaveLength(1));
    }

    it("TC1: images with blank text do not send on Send and show the reason", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      await attachOne();
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(alertText()).toBe("Add a message to send with the images.");
      expect(document.querySelector(".chat-message-user")).toBeNull();
      expect(previewNames()).toHaveLength(1);
    });

    it("TC2: images with blank text do not send on Shift+Enter and show the same reason", async () => {
      render(<Chat events={[]} attachments withAttachmentAdapter />);
      await attachOne();
      fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: true });
      expect(alertText()).toBe("Add a message to send with the images.");
      expect(document.querySelector(".chat-message-user")).toBeNull();
    });

    it("TC3: images and text send, and the composer clears its images", async () => {
      render(
        <Chat
          events={[{ type: "text", text: "Seen." }, { type: "done", sessionId: "s", result: "", isError: false }]}
          attachments
          withAttachmentAdapter
        />,
      );
      await attachOne();
      send("look at this");
      await screen.findByText("Seen.");
      expect(previewNames()).toEqual([]);
      expect(screen.getByText("look at this")).toBeTruthy();
    });

    it("TC4: running with the queue, images and text: Queue queues nothing and keeps both", async () => {
      await startHangingRun({ attachments: true, withAttachmentAdapter: true });
      await attachOne();
      fireEvent.change(screen.getByLabelText("Message"), { target: { value: "next" } });
      moveClockPast(GUARD_MS + 100);
      fireEvent.click(screen.getByRole("button", { name: "Queue" }));
      expect(queuedRows()).toEqual([]);
      expect(composerText()).toBe("next");
      expect(previewNames()).toHaveLength(1);
      expect(alertText()).toBe("Images send with your next message, after this reply ends.");
    });

    it("TC5: the same with Shift+Enter queues nothing and shows the same reason", async () => {
      await startHangingRun({ attachments: true, withAttachmentAdapter: true });
      await attachOne();
      typeAndKey("next", "Enter", { shiftKey: true });
      expect(queuedRows()).toEqual([]);
      expect(composerText()).toBe("next");
      expect(alertText()).toBe("Images send with your next message, after this reply ends.");
    });

    it("TC6: running with the queue and text only, Queue queues as in 0.7.0", async () => {
      await startHangingRun({ attachments: true, withAttachmentAdapter: true });
      typeAndKey("hi", "Enter", { shiftKey: true });
      expect(queuedRows()).toEqual(["hi"]);
    });
  });

  describe("message images (3.5)", () => {
    /** Sends two PNGs with text and waits for the reply to end. */
    async function sendTwoImages(thread: Partial<ChatProps> = {}) {
      render(
        <Chat
          events={[{ type: "text", text: "Done." }, { type: "done", sessionId: "s", result: "", isError: false }]}
          attachments
          withAttachmentAdapter
          {...thread}
        />,
      );
      pick([pngFile("one.png"), pngFile("two.png")]);
      await waitFor(() => expect(previewNames()).toHaveLength(2));
      send("look");
      await screen.findByText("Done.");
    }

    it("TC1: a sent message shows two linked images above the text in the default layout", async () => {
      await sendTwoImages();
      const row = document.querySelector(".chat-message-images")!;
      const images = row.querySelectorAll("img");
      expect(images).toHaveLength(2);
      const bubble = document.querySelector(".chat-message-user")!;
      expect(bubble.firstElementChild).toBe(row);
    });

    it("TC2: the same in the labelled layout, inside the user box", async () => {
      await sendTwoImages({ speakers: { user: "You", assistant: "Agent" } });
      const row = document.querySelector(".chat-message-images")!;
      expect(row.querySelectorAll("img")).toHaveLength(2);
      expect(row.parentElement?.className).toContain("rounded-[10px]");
    });

    it("TC3: a restored transcript message shows its images with the prop off", () => {
      const initialMessages = transcriptToThreadMessages([
        {
          role: "user",
          text: "restored",
          attachments: [{ url: "/files/a.png", name: "a.png", contentType: "image/png" }],
        },
      ]);
      render(<Chat events={[]} initialMessages={initialMessages} />);
      const images = document.querySelectorAll(".chat-message-images img");
      expect(images).toHaveLength(1);
      expect(images[0]?.getAttribute("src")).toBe("/files/a.png");
    });

    it("TC4: a message without attachments has no image row", async () => {
      render(
        <Chat events={[{ type: "text", text: "Done." }, { type: "done", sessionId: "s", result: "", isError: false }]} />,
      );
      send("plain");
      await screen.findByText("Done.");
      expect(document.querySelector(".chat-message-images")).toBeNull();
    });

    it("TC5: each image links to its source in a new tab without the opener", async () => {
      await sendTwoImages();
      const link = document.querySelector(".chat-message-images a")!;
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noreferrer");
      expect(link.getAttribute("href")).toBe(link.querySelector("img")?.getAttribute("src"));
    });
  });
});

/** A settled reply with one fenced bash block, for the copyAndHighlight cases. */
const BASH_REPLY: ThreadMessageLike[] = [
  {
    role: "assistant",
    content: [{ type: "text", text: "Run this:\n\n```bash\ncd /opt/service\ngit pull --ff-only origin main\n```" }],
  },
];

describe("Thread expandableTools", () => {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});

  beforeEach(() => {
    writeText.mockClear();
    writeText.mockImplementation(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  });

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });

  const BASH_PART = { type: "tool-call", toolCallId: "t1", toolName: "Bash", args: { inputText: "pnpm run lint" }, result: "ok" };

  function replyWith(part: object, extra: Partial<ComponentProps<typeof Chat>> = {}) {
    return (
      <Chat events={[]} expandableTools initialMessages={[{ role: "assistant", content: [part as never] }]} {...extra} />
    );
  }

  it("draws a command row with a summary and, once opened, its command and output", () => {
    const { unmount } = render(replyWith(BASH_PART));
    const row = document.querySelector<HTMLDetailsElement>("details.chat-tool[data-status=done]");
    expect(row).not.toBeNull();
    expect(row!.querySelector("summary")!.textContent).toContain("Bash");
    expect(row!.querySelector("summary")!.textContent).toContain("pnpm run lint");
    fireEvent.click(row!.querySelector("summary")!);
    expect(row!.open).toBe(true);
    expect(row!.textContent).toContain("Command");
    expect(row!.textContent).toContain("Output");
    expect(row!.querySelector("pre[aria-label='Output']")!.textContent).toBe("ok");
    unmount();

    render(
      replyWith({
        type: "tool-call",
        toolCallId: "t2",
        toolName: "Read",
        args: { path: "src/lib/a.md", input: { path: null, content: "x" } },
        result: "ok",
      }),
    );
    const readRow = document.querySelector<HTMLDetailsElement>("details.chat-tool")!;
    expect(readRow.querySelector("summary")!.textContent).toContain("a.md");
    fireEvent.click(readRow.querySelector("summary")!);
    expect(readRow.textContent).toContain("src/lib/a.md");
    expect(readRow.querySelector("pre[aria-label='Args']")!.textContent).toBe('{\n  "path": null,\n  "content": "x"\n}');
  });

  it("keeps today's line for a part with only a path, even with the flag on", () => {
    render(replyWith({ type: "tool-call", toolCallId: "t1", toolName: "Read", args: { path: "a.md" }, result: "done" }));
    expect(document.querySelector("details.chat-tool")).toBeNull();
    expect(document.querySelector("p.chat-tool")!.textContent).toBe("Read · a.md");
  });

  it("keeps today's line for a command row with the flag off", () => {
    render(replyWith(BASH_PART, { expandableTools: false }));
    expect(document.querySelector("details.chat-tool")).toBeNull();
    expect(document.querySelector("p.chat-tool")).not.toBeNull();
  });

  it("marks a failed part as failed and shows its output as error output", () => {
    render(replyWith({ ...BASH_PART, result: "boom", isError: true }));
    const row = document.querySelector<HTMLDetailsElement>("details.chat-tool")!;
    expect(row.dataset.status).toBe("failed");
    fireEvent.click(row.querySelector("summary")!);
    expect(row.textContent).toContain("Error output");
    expect(row.querySelector("pre[aria-label='Error output']")!.textContent).toBe("boom");
  });

  it("copies the input, then the output, and reads Copied on the clicked button", async () => {
    render(replyWith(BASH_PART));
    const row = document.querySelector<HTMLDetailsElement>("details.chat-tool")!;
    fireEvent.click(row.querySelector("summary")!);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("pnpm run lint"));
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy output" }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith("ok"));
  });

  it("uses the tool row labels for the section titles and the output button", () => {
    render(replyWith(BASH_PART, { labels: { toolOutput: "Result", copyOutput: "Copy result" } }));
    const row = document.querySelector<HTMLDetailsElement>("details.chat-tool")!;
    fireEvent.click(row.querySelector("summary")!);
    expect(row.textContent).toContain("Result");
    expect(screen.getByRole("button", { name: "Copy result" })).toBeTruthy();
  });

  it("shows running while the result is pending, then a duration once it arrives", async () => {
    const reply = steppedFetch();
    render(<ChatWithFetch fetch={reply.fetch} expandableTools />);
    send("Lint it");
    reply.push({ type: "tool", id: "t1", name: "Bash", input: { command: "pnpm run lint" } });
    await screen.findByText("running…");
    reply.push({ type: "tool_result", id: "t1", isError: false });
    await waitFor(() => expect(screen.queryByText("running…")).toBeNull());
    const meta = document.querySelector("details.chat-tool .tabular-nums")!;
    expect(meta.textContent).toMatch(/^\d+(ms|\.\ds)$/);
    reply.end();
  });
});

describe("Thread groupTools", () => {
  const GROUP_REPLY: ThreadMessageLike[] = [
    {
      role: "assistant",
      content: [
        { type: "text", text: "Before the tools." },
        {
          type: "tool-call",
          toolCallId: "g1",
          toolName: "Read",
          args: { path: "a.md", input: { file_path: "a.md" } },
          result: "done",
        },
        { type: "tool-call", toolCallId: "g2", toolName: "Grep", args: { input: { pattern: "x" } }, result: "done" },
        { type: "tool-call", toolCallId: "g3", toolName: "Bash", args: { inputText: "ls" }, result: "ok" },
        { type: "text", text: "After the tools." },
      ],
    },
  ];

  function SpecialTool() {
    return <p data-testid="special">Special</p>;
  }

  const MIXED_REPLY: ThreadMessageLike[] = [
    {
      role: "assistant",
      content: [
        { type: "tool-call", toolCallId: "m1", toolName: "Read", args: { path: "a.md" }, result: "done" },
        { type: "tool-call", toolCallId: "m2", toolName: "Special", args: {}, result: "done" },
        { type: "tool-call", toolCallId: "m3", toolName: "Bash", args: { inputText: "ls" }, result: "done" },
      ],
    },
  ];

  it("TC1: folds adjacent tool calls into a collapsed group with a count-first header", () => {
    const { unmount } = render(<Chat events={[]} groupTools expandableTools initialMessages={GROUP_REPLY} />);

    const group = document.querySelector<HTMLDetailsElement>("details.chat-tool-group")!;
    expect(group).not.toBeNull();
    expect(group.open).toBe(false);
    expect(group.dataset.status).toBe("done");
    expect(group.querySelector("summary")!.textContent).toBe("3 steps · 1 read, 1 search, 1 command");
    expect(group.querySelector("summary .sr-only")).toBeNull();

    expect(screen.getByText("Before the tools.").closest(".chat-tool-group")).toBeNull();
    expect(screen.getByText("After the tools.").closest(".chat-tool-group")).toBeNull();

    fireEvent.click(group.querySelector("summary")!);
    expect(group.open).toBe(true);
    expect(group.querySelectorAll("details.chat-tool-row")).toHaveLength(3);
    unmount();

    render(
      <Chat
        events={[]}
        groupTools
        expandableTools
        initialMessages={[
          {
            role: "assistant",
            content: [
              { type: "tool-call", toolCallId: "f1", toolName: "Read", args: { path: "a.md" }, result: "done" },
              {
                type: "tool-call",
                toolCallId: "f2",
                toolName: "Read",
                args: { path: "b.md" },
                result: "boom",
                isError: true,
              },
            ],
          },
        ]}
      />,
    );
    const failed = document.querySelector<HTMLDetailsElement>("details.chat-tool-group")!;
    expect(failed.dataset.status).toBe("failed");
    const failedSummary = failed.querySelector("summary")!;
    expect(failedSummary.querySelector(".sr-only")!.textContent).toBe(", 1 failed");
    expect(failedSummary.textContent).toBe("2 steps · 2 reads, 1 failed");
  });

  it("TC2: keeps a by-name tool outside the groups in the default and labelled layouts", () => {
    const { unmount } = render(
      <Chat events={[]} groupTools toolsByName={{ Special: SpecialTool }} initialMessages={MIXED_REPLY} />,
    );

    let groups = [...document.querySelectorAll<HTMLDetailsElement>("details.chat-tool-group")];
    expect(groups).toHaveLength(2);
    expect(groups[0]!.querySelector("summary")!.textContent).toBe("1 step · 1 read");
    expect(groups[1]!.querySelector("summary")!.textContent).toBe("1 step · 1 command");
    const special = screen.getByTestId("special");
    expect(special.closest(".chat-tool-group")).toBeNull();
    expect(
      [...document.querySelectorAll(".chat-tool-group, [data-testid=special]")].map((element) =>
        element.getAttribute("data-testid") ?? "group",
      ),
    ).toEqual(["group", "special", "group"]);
    unmount();

    render(
      <Chat
        events={[]}
        groupTools
        speakers={{ user: "You", assistant: "Agent" }}
        toolsByName={{ Special: SpecialTool }}
        toolsInCard={["Special"]}
        initialMessages={MIXED_REPLY}
      />,
    );
    groups = [...document.querySelectorAll<HTMLDetailsElement>("details.chat-tool-group")];
    expect(groups).toHaveLength(2);
    const labelledSpecial = screen.getByTestId("special");
    expect(labelledSpecial.closest(".chat-tool-group")).toBeNull();
    expect(labelledSpecial.closest(".chat-message-card")).not.toBeNull();
    expect(groups.every((group) => group.closest(".chat-message-card") !== null)).toBe(true);
  });

  it("keeps a registered tool UI outside the groups in the default and labelled layouts", () => {
    const { unmount } = render(
      <Chat events={[]} groupTools toolUIs={<RegisteredTool />} initialMessages={REGISTERED_REPLY} />,
    );

    let groups = [...document.querySelectorAll<HTMLDetailsElement>("details.chat-tool-group")];
    expect(groups).toHaveLength(2);
    expect(groups[0]!.querySelector("summary")!.textContent).toBe("1 step · 1 read");
    expect(groups[1]!.querySelector("summary")!.textContent).toBe("1 step · 1 command");
    const registered = screen.getByTestId("registered");
    expect(registered.closest(".chat-tool-group")).toBeNull();
    expect(
      [...document.querySelectorAll(".chat-tool-group, [data-testid=registered]")].map((element) =>
        element.getAttribute("data-testid") ?? "group",
      ),
    ).toEqual(["group", "registered", "group"]);
    unmount();

    render(
      <Chat
        events={[]}
        groupTools
        toolUIs={<RegisteredTool />}
        speakers={{ user: "You", assistant: "Agent" }}
        initialMessages={REGISTERED_REPLY}
      />,
    );
    groups = [...document.querySelectorAll<HTMLDetailsElement>("details.chat-tool-group")];
    expect(groups).toHaveLength(2);
    const labelledRegistered = screen.getByTestId("registered");
    expect(labelledRegistered.closest(".chat-message-card")).not.toBeNull();
    expect(labelledRegistered.closest(".chat-tool-group")).toBeNull();
    expect(groups.every((group) => group.closest(".chat-message-card") !== null)).toBe(true);
  });

  it("TC3: leaves the reply to today's tool lines with the flag off", () => {
    render(<Chat events={[]} initialMessages={GROUP_REPLY} />);

    expect(document.querySelector(".chat-tool-group")).toBeNull();
    const lines = [...document.querySelectorAll("p.chat-tool")];
    expect(lines).toHaveLength(3);
    expect(lines.some((line) => line.textContent?.includes("Read · a.md"))).toBe(true);
  });

  it("TC4: keeps the open group mounted and open while the turn streams", async () => {
    const reply = steppedFetch();
    render(<ChatWithFetch fetch={reply.fetch} groupTools expandableTools />);

    send();
    reply.push({ type: "tool", id: "t1", name: "Read", input: { file_path: "/a/a.swift" } });
    await waitFor(() => {
      const group = document.querySelector("details.chat-tool-group");
      expect(group?.querySelector("summary")?.textContent).toBe("1 step · 1 running");
      expect(group?.getAttribute("data-status")).toBe("running");
    });
    const group = document.querySelector<HTMLDetailsElement>("details.chat-tool-group")!;
    fireEvent.click(group.querySelector("summary")!);
    expect(group.open).toBe(true);

    reply.push(
      { type: "tool", id: "t2", name: "Bash", input: { command: "ls" } },
      { type: "tool_result", id: "t1", isError: false },
    );
    await waitFor(() => {
      expect(document.querySelector("details.chat-tool-group")?.querySelector("summary")?.textContent).toBe(
        "2 steps · 1 done, 1 running",
      );
    });
    expect(document.querySelector("details.chat-tool-group")).toBe(group);
    expect(group.open).toBe(true);

    reply.push({ type: "tool_result", id: "t2", isError: false }, DONE);
    reply.end();
    await waitFor(() => {
      expect(group.querySelector("summary")?.textContent).toBe("2 steps · 1 read, 1 command");
    });
    expect(document.querySelector("details.chat-tool-group")).toBe(group);
    expect(group.open).toBe(true);
  });
});

describe("Thread copyAndHighlight", () => {
  describe("off path pin (D13)", () => {
    // The class string of today's code block wrapper. A change here changes every app's DOM.
    const OFF_BLOCK_CLASS =
      "my-2 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] overflow-hidden rounded-md border bg-muted";

    it("keeps the wrapper class and the language line with the prop unset", () => {
      render(<Chat events={[]} initialMessages={BASH_REPLY} />);
      const pre = document.querySelector<HTMLElement>(".chat-message pre");
      expect(pre).not.toBeNull();
      const wrapper = pre!.parentElement!;
      expect(wrapper.className).toBe(OFF_BLOCK_CLASS);
      expect(wrapper.firstElementChild!.textContent).toBe("bash");
    });

    it("renders one pre holding the code, with no button inside the block", () => {
      render(<Chat events={[]} initialMessages={BASH_REPLY} />);
      const pres = document.querySelectorAll(".chat-message pre");
      expect(pres).toHaveLength(1);
      expect(pres[0]!.textContent).toBe("cd /opt/service\ngit pull --ff-only origin main\n");
      expect(pres[0]!.parentElement!.querySelector("button")).toBeNull();
    });

    it("has no Copy reply button on a settled reply with the prop unset", () => {
      render(<Chat events={[]} initialMessages={BASH_REPLY} />);
      expect(screen.queryByRole("button", { name: "Copy reply" })).toBeNull();
    });
  });

  describe("code block (4.1)", () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});

    beforeEach(() => {
      writeText.mockClear();
      writeText.mockImplementation(async () => {});
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    });

    afterEach(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      vi.useRealTimers();
    });

    /** A settled reply with one fenced block in the given language and code. */
    function reply(language: string, code: string): ThreadMessageLike[] {
      return [{ role: "assistant", content: [{ type: "text", text: `Here:\n\n\`\`\`${language}\n${code}\`\`\`` }] }];
    }

    it("shows the language and a Copy code button on a bash block", () => {
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("bash", "echo hi\n")} />);
      const header = document.querySelector<HTMLElement>(".chat-code-block > div")!;
      expect(header.textContent).toContain("bash");
      expect(screen.getByRole("button", { name: "Copy code" }).textContent).toBe("Copy");
    });

    it("shows an empty left side and the Copy button when the fence names no language", () => {
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("", "echo hi\n")} />);
      const header = document.querySelector<HTMLElement>(".chat-code-block > div")!;
      expect(header.firstElementChild!.textContent).toBe("");
      expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
    });

    it("highlights bash, python and ts with coloured token spans", () => {
      const cases: [string, string][] = [
        ["bash", "git pull --ff-only origin main\n"],
        ["python", "def run(name):\n    return 'x'\n"],
        ["ts", "const value = 1;\n"],
      ];
      for (const [language, code] of cases) {
        const { unmount } = render(<Chat events={[]} copyAndHighlight initialMessages={reply(language, code)} />);
        const coloured = document.querySelectorAll<HTMLElement>(".chat-code-block pre span[style*='color']");
        expect(coloured.length, language).toBeGreaterThan(0);
        unmount();
      }
    });

    it("draws a language with no grammar as plain text with its label and Copy", () => {
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("toml", "key = 1\n")} />);
      expect(document.querySelector(".chat-code-block > div")!.textContent).toContain("toml");
      expect(document.querySelector(".chat-code-block pre")!.textContent).toBe("key = 1");
      expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
    });

    it("copies the code without the fence newline, and keeps tabs and blank lines", async () => {
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("bash", "echo hi\n")} />);
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith("echo hi"));
    });

    it("keeps inner tabs and blank lines exactly", async () => {
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("bash", "a\n\n\tb\n")} />);
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith("a\n\n\tb"));
    });

    it("shows Copied with a check for 3000 ms after a copy", async () => {
      vi.useFakeTimers();
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("bash", "echo hi\n")} />);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy code" })));
      const copied = screen.getByRole("button", { name: "Copied" });
      expect(copied.getAttribute("data-copied")).toBe("true");
      await act(async () => vi.advanceTimersByTime(3000));
      expect(screen.getByRole("button", { name: "Copy code" }).getAttribute("data-copied")).toBeNull();
    });

    it("restarts the 3000 ms when Copy is clicked again", async () => {
      vi.useFakeTimers();
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("bash", "echo hi\n")} />);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy code" })));
      await act(async () => vi.advanceTimersByTime(2000));
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copied" })));
      await act(async () => vi.advanceTimersByTime(2000));
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
      await act(async () => vi.advanceTimersByTime(1000));
      expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
    });

    it("keeps Copy code when the copy fails", async () => {
      writeText.mockImplementation(async () => {
        throw new Error("denied");
      });
      Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
      render(<Chat events={[]} copyAndHighlight initialMessages={reply("bash", "echo hi\n")} />);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy code" })));
      const button = screen.getByRole("button", { name: "Copy code" });
      expect(button.getAttribute("data-copied")).toBeNull();
      Reflect.deleteProperty(document, "execCommand");
    });
  });

  describe("Copy reply (4.2)", () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});

    beforeEach(() => {
      writeText.mockClear();
      writeText.mockImplementation(async () => {});
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    });

    afterEach(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      vi.useRealTimers();
    });

    const TOOL_PART = { type: "tool-call", toolCallId: "t1", toolName: "Read", args: { path: "a.ts" }, result: "ok" };

    it("copies the text parts joined by a blank line and skips tool parts", async () => {
      render(
        <Chat
          events={[]}
          copyAndHighlight
          initialMessages={[
            {
              role: "assistant",
              content: [
                { type: "text", text: "part one" },
                TOOL_PART as never,
                { type: "text", text: "part two" },
              ],
            },
          ]}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Copy reply" }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith("part one\n\npart two"));
    });

    it("draws no Copy reply while the reply runs", async () => {
      const reply = steppedFetch();
      render(<ChatWithFetch fetch={reply.fetch} copyAndHighlight />);
      send();
      reply.push({ type: "text", text: "Still writing" });
      await screen.findByText("Still writing");
      expect(screen.queryByRole("button", { name: "Copy reply" })).toBeNull();
      reply.end();
    });

    it("draws no Copy reply for a reply with only a tool part", () => {
      render(
        <Chat
          events={[]}
          copyAndHighlight
          initialMessages={[{ role: "assistant", content: [TOOL_PART as never] }]}
        />,
      );
      expect(screen.queryByRole("button", { name: "Copy reply" })).toBeNull();
    });

    it("draws no Copy reply on a user message or a context row", () => {
      render(
        <Chat
          events={[]}
          copyAndHighlight
          initialMessages={[
            { role: "user", content: [{ type: "text", text: "a question" }] },
            { role: "user", content: [{ type: "text", text: "context" }], metadata: { custom: { kind: CONTEXT_KIND } } },
          ]}
        />,
      );
      expect(screen.queryByRole("button", { name: "Copy reply" })).toBeNull();
    });

    it("places Copy reply after the time line and before the footer in the default layout", () => {
      render(
        <Chat
          events={[]}
          copyAndHighlight
          showMessageTime
          AssistantMessageFooter={AssistantFooter}
          initialMessages={[{ role: "assistant", content: [{ type: "text", text: "Done." }] }]}
        />,
      );
      const button = screen.getByRole("button", { name: "Copy reply" });
      const time = document.querySelector(".chat-message-time")!;
      const footer = screen.getByTestId("assistant-footer");
      expect(time.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(button.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("places Copy reply after the by-name tool and before the footer in the labelled layout", () => {
      render(
        <Chat
          events={[]}
          copyAndHighlight
          speakers={{ user: "You", assistant: "Agent" }}
          toolsByName={{ Read: () => <p data-testid="by-name-tool" /> }}
          AssistantMessageFooter={AssistantFooter}
          initialMessages={[
            { role: "assistant", content: [TOOL_PART as never, { type: "text", text: "Done." }] },
          ]}
        />,
      );
      const tool = screen.getByTestId("by-name-tool");
      const button = screen.getByRole("button", { name: "Copy reply" });
      const footer = screen.getByTestId("assistant-footer");
      expect(tool.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(button.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("shows Copied for 3000 ms after a click, then Copy reply", async () => {
      vi.useFakeTimers();
      render(
        <Chat
          events={[]}
          copyAndHighlight
          initialMessages={[{ role: "assistant", content: [{ type: "text", text: "Done." }] }]}
        />,
      );
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy reply" })));
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
      await act(async () => vi.advanceTimersByTime(3000));
      expect(screen.getByRole("button", { name: "Copy reply" })).toBeTruthy();
    });
  });

  describe("labels and overrides (4.3)", () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});

    beforeEach(() => {
      writeText.mockClear();
      writeText.mockImplementation(async () => {});
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    });

    afterEach(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    });

    const CODE_REPLY: ThreadMessageLike[] = [
      { role: "assistant", content: [{ type: "text", text: "```bash\necho hi\n```" }] },
    ];

    it("replaces each new label, visible text and accessible name", async () => {
      render(
        <Chat
          events={[]}
          copyAndHighlight
          labels={{ copy: "Duplicar", copyCode: "Copiar código", copied: "Copiado", copyReply: "Copiar respuesta" }}
          initialMessages={[{ role: "assistant", content: [{ type: "text", text: "```bash\necho hi\n```\n\nDone." }] }]}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Copiar código" }));
      expect(await screen.findByRole("button", { name: "Copiado" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Copiar respuesta" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Copy reply" })).toBeNull();
    });

    it("lets an app SyntaxHighlighter replace the highlighted block, and keeps Copy reply", () => {
      const AppBlock = ({ code }: { readonly code: string }) => <p data-testid="app-block">{code}</p>;
      render(
        <Chat
          events={[]}
          copyAndHighlight
          markdownComponents={{ SyntaxHighlighter: AppBlock as never }}
          initialMessages={CODE_REPLY}
        />,
      );
      expect(screen.getByTestId("app-block")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Copy code" })).toBeNull();
      expect(screen.getByRole("button", { name: "Copy reply" })).toBeTruthy();
    });
  });
});

describe("Thread compact marker", () => {
  const COMPACT_AUTO = "Compacted automatically near the context limit · the agent continues from a summary";
  const COMPACT_MANUAL = "Compacted by you · the agent continues from a summary";
  const COMPACT_IDLE = "Compacted while idle, before the cache expired · the agent continues from a summary";

  /** A stored compact data part, as the adapter and the transcript make it. */
  function compactPart(trigger: "auto" | "manual" | "idle", time?: string) {
    return { type: "data", name: "compact", data: time === undefined ? { trigger } : { trigger, time } };
  }

  /** A finished assistant row with the given parts. */
  function assistantRow(content: object[], custom: Record<string, unknown> = {}): ThreadMessageLike {
    return { role: "assistant", content, metadata: { custom } } as ThreadMessageLike;
  }

  /** The message roots of the thread, in order. */
  function messageRoots(): Element[] {
    return Array.from(document.querySelectorAll(".chat-message"));
  }

  it("compact TC1: an auto compact part renders one separator named with the cp6 text", () => {
    render(
      <Chat
        events={[]}
        initialMessages={[
          userRow("Question one"),
          assistantRow([{ type: "text", text: "Answer one." }]),
          userRow("Question two"),
          assistantRow([compactPart("auto"), { type: "text", text: "Answer two." }]),
        ]}
      />,
    );

    const separators = screen.getAllByRole("separator");
    expect(separators).toHaveLength(1);
    expect(separators[0]?.getAttribute("aria-label")).toBe(COMPACT_AUTO);
    expect(separators[0]?.textContent).toContain(COMPACT_AUTO);
  });

  it.each([
    ["manual", COMPACT_MANUAL],
    ["idle", COMPACT_IDLE],
  ] as const)("compact TC2: a %s compact part renders its own text", (trigger, text) => {
    render(
      <Chat
        events={[]}
        initialMessages={[assistantRow([compactPart(trigger), { type: "text", text: "Next." }])]}
      />,
    );

    expect(screen.getByRole("separator", { name: text })).toBeTruthy();
  });

  it("compact TC3: the labels prop replaces every text", () => {
    render(
      <Chat
        events={[]}
        labels={{ compactAuto: "Auto text", compactManual: "Manual text", compactIdle: "Idle text" }}
        initialMessages={[
          assistantRow([compactPart("auto")]),
          assistantRow([compactPart("manual")]),
          assistantRow([compactPart("idle")]),
        ]}
      />,
    );

    expect(screen.getByRole("separator", { name: "Auto text" })).toBeTruthy();
    expect(screen.getByRole("separator", { name: "Manual text" })).toBeTruthy();
    expect(screen.getByRole("separator", { name: "Idle text" })).toBeTruthy();
  });

  it("compact TC4: messages before the marker's message fade, the marker's message and later ones do not", () => {
    render(
      <Chat
        events={[]}
        initialMessages={[
          userRow("Q1"),
          assistantRow([{ type: "text", text: "A1" }]),
          userRow("Q2"),
          assistantRow([compactPart("auto"), { type: "text", text: "A2" }]),
          userRow("Q3"),
          assistantRow([{ type: "text", text: "A3" }]),
        ]}
      />,
    );

    const roots = messageRoots();
    expect(roots).toHaveLength(6);
    roots.forEach((root, index) => {
      if (index < 3) {
        expect(root.classList.contains("chat-message-compacted"), `message ${index}`).toBe(true);
        expect(root.classList.contains("opacity-45"), `message ${index}`).toBe(true);
      } else {
        expect(root.classList.contains("chat-message-compacted"), `message ${index}`).toBe(false);
        expect(root.classList.contains("opacity-45"), `message ${index}`).toBe(false);
      }
    });
  });

  it("compact TC5: with two compact messages only the messages before the newest fade", () => {
    render(
      <Chat
        events={[]}
        initialMessages={[
          userRow("Q1"),
          assistantRow([compactPart("auto"), { type: "text", text: "A1" }]),
          userRow("Q2"),
          assistantRow([compactPart("manual"), { type: "text", text: "A2" }]),
          userRow("Q3"),
          assistantRow([{ type: "text", text: "A3" }]),
        ]}
      />,
    );

    const faded = messageRoots().map((root) => root.classList.contains("chat-message-compacted"));
    expect(faded).toEqual([true, true, true, false, false, false]);
  });

  it("compact TC6: the time shows in the separator only with showMessageTime, from data.time", () => {
    const { unmount } = render(
      <Chat events={[]} initialMessages={[assistantRow([compactPart("auto", TIME)])]} />,
    );
    expect(screen.getByRole("separator").querySelector("time")).toBeNull();
    unmount();

    render(
      <Chat
        events={[]}
        showMessageTime
        initialMessages={[assistantRow([compactPart("auto", TIME)])]}
      />,
    );
    const time = screen.getByRole("separator").querySelector("time");
    expect(time?.getAttribute("datetime")).toBe(TIME);
    expect(time?.textContent).toBe(formatMessageTime(new Date(TIME), new Date()));
  });

  it("compact TC7: with speakers the separator sits outside the reply card", () => {
    render(
      <Chat
        events={[]}
        speakers={{ user: "You", assistant: "agent" }}
        initialMessages={[
          userRow("Question"),
          assistantRow([{ type: "text", text: "Before." }]),
          assistantRow([compactPart("auto"), { type: "text", text: "After." }]),
        ]}
      />,
    );

    const separator = screen.getByRole("separator");
    expect(separator.closest(".chat-message-card")).toBeNull();
    expect(separator.closest(".chat-message")).not.toBeNull();
    // The card and the outer parts draw nothing for the data part, so the marker text appears once.
    expect(screen.getAllByText(COMPACT_AUTO)).toHaveLength(1);
  });

  it("compact TC8: a finished message with only a compact part draws no card, no Thinking, no time line and no slot", () => {
    render(
      <Chat
        events={[]}
        showMessageTime
        speakers={{ user: "You", assistant: "agent" }}
        AssistantMessageHeader={AssistantHeader}
        initialMessages={[assistantRow([compactPart("manual")])]}
      />,
    );

    expect(screen.getByRole("separator")).toBeTruthy();
    expect(document.querySelector(".chat-message-card")).toBeNull();
    expect(document.querySelector(".chat-thinking")).toBeNull();
    expect(screen.queryByTestId("assistant-header")).toBeNull();
    expect(document.querySelector("time")).toBeNull();
  });

  it("compact TC8b: in the default layout a finished compact-only message draws no time line and no Thinking", () => {
    render(
      <Chat
        events={[]}
        showMessageTime
        AssistantMessageFooter={AssistantFooter}
        initialMessages={[assistantRow([compactPart("manual")])]}
      />,
    );

    expect(screen.getByRole("separator")).toBeTruthy();
    expect(document.querySelector(".chat-thinking")).toBeNull();
    expect(document.querySelector(".chat-message-time")).toBeNull();
    expect(screen.queryByTestId("assistant-footer")).toBeNull();
  });

  it("compact TC9: a running message with only a compact part draws the separator and the Thinking row", async () => {
    render(<Chat events={[{ type: "compact", trigger: "auto" }]} hang />);

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Read my note" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("separator", { name: COMPACT_AUTO })).toBeTruthy();
    expect(document.querySelector(".chat-thinking")).not.toBeNull();
  });

  it("compact TC10: a thread with no compact part has no separator and no compacted class", () => {
    render(
      <Chat
        events={[]}
        initialMessages={[userRow("Question"), assistantRow([{ type: "text", text: "Reply." }])]}
      />,
    );

    expect(document.querySelector('[role="separator"]')).toBeNull();
    expect(document.querySelector(".chat-message-compacted")).toBeNull();
    expect(messageRoots().every((root) => !root.className.endsWith(" "))).toBe(true);
  });

  it("compact TC11: a labelled reply without a compact part keeps the old root and has no inner wrapper", () => {
    render(
      <Chat
        events={[]}
        speakers={{ user: "You", assistant: "agent" }}
        initialMessages={[assistantRow([{ type: "text", text: "Plain reply." }])]}
      />,
    );

    const root = document.querySelector<HTMLElement>(".chat-message-assistant")!;
    expect(root.className).toContain("mr-auto");
    expect(root.className).toContain("max-w-[86%]");
    expect(root.className).not.toContain("w-full");
    // The card is a direct child of the root, so no wrapper was added.
    const card = root.querySelector(".chat-message-card");
    expect(card).not.toBeNull();
    expect(card!.parentElement).toBe(root);
  });

  it("compact TC12: a labelled reply with a compact part spans the width, and the card sits in a max-w-[86%] wrapper", () => {
    render(
      <Chat
        events={[]}
        speakers={{ user: "You", assistant: "agent" }}
        initialMessages={[assistantRow([compactPart("auto"), { type: "text", text: "After." }])]}
      />,
    );

    const root = document.querySelector<HTMLElement>(".chat-message-assistant")!;
    expect(root.className).toContain("w-full");
    expect(root.className).not.toContain("max-w-[86%]");
    const separator = screen.getByRole("separator");
    expect(separator.parentElement).toBe(root);
    // The card is inside a wrapper that keeps the old 86% width, and the wrapper is in the root.
    const card = root.querySelector(".chat-message-card")!;
    expect(card.closest(".max-w-\\[86\\%\\]")).not.toBeNull();
    expect(card.closest(".max-w-\\[86\\%\\]")!.parentElement).toBe(root);
    expect(separator.closest(".chat-message-card")).toBeNull();
  });
});

describe("Thread modelChangeLine", () => {
  const MODEL_TEXT =
    "Model changed from sonnet · medium to opus · medium. The next reply re-reads this chat without cache.";
  const EFFORT_TEXT = "Effort changed from opus · medium to opus · high. The cache is kept.";
  const SONNET_MEDIUM = (text = "First") => userRow(text, { model: "sonnet", effort: "medium" });
  const OPUS_MEDIUM = (text = "Second") => userRow(text, { model: "opus", effort: "medium" });
  const OPUS_HIGH = (text = "Third") => userRow(text, { model: "opus", effort: "high" });
  const TIME_LATER = "2020-03-04T11:30:00.000Z";
  const speakers = { user: "you", assistant: "agent" } as const;

  function lines(): Element[] {
    return Array.from(document.querySelectorAll(".chat-model-change-line"));
  }

  it("TC1: draws no line when modelChangeLine is unset", () => {
    render(<Chat events={[]} initialMessages={[SONNET_MEDIUM(), OPUS_MEDIUM()]} />);
    expect(lines()).toHaveLength(0);
  });

  it("TC2: draws one model line with both pairs when the model changes", () => {
    render(<Chat events={[]} modelChangeLine initialMessages={[SONNET_MEDIUM(), OPUS_MEDIUM()]} />);
    const line = screen.getByRole("separator", { name: MODEL_TEXT });
    expect(lines()).toHaveLength(1);
    expect(line).toBe(lines()[0]);
    expect(line.getAttribute("data-change")).toBe("model");
    expect(line.textContent).toBe(MODEL_TEXT);
    expect(line.parentElement?.className).toContain("w-full");
  });

  it("TC3: draws the effort text when only the effort changes", () => {
    render(
      <Chat
        events={[]}
        modelChangeLine
        initialMessages={[OPUS_MEDIUM("First"), OPUS_HIGH()]}
      />,
    );
    const line = screen.getByRole("separator", { name: EFFORT_TEXT });
    expect(line.getAttribute("data-change")).toBe("effort");
    expect(lines()).toHaveLength(1);
  });

  it("TC4: draws one model line when the model and the effort both change", () => {
    render(<Chat events={[]} modelChangeLine initialMessages={[SONNET_MEDIUM(), OPUS_HIGH()]} />);
    expect(lines()).toHaveLength(1);
    expect(lines()[0]?.getAttribute("data-change")).toBe("model");
  });

  it("TC5: draws no line when the pairs are equal", () => {
    render(
      <Chat events={[]} modelChangeLine initialMessages={[SONNET_MEDIUM(), SONNET_MEDIUM("Again")]} />,
    );
    expect(lines()).toHaveLength(0);
  });

  it("TC6: draws no line when the effort is missing on either message", () => {
    const { unmount } = render(
      <Chat
        events={[]}
        modelChangeLine
        initialMessages={[SONNET_MEDIUM(), userRow("Second", { model: "opus" })]}
      />,
    );
    expect(lines()).toHaveLength(0);
    unmount();

    render(
      <Chat
        events={[]}
        modelChangeLine
        initialMessages={[userRow("First", { model: "sonnet" }), OPUS_MEDIUM()]}
      />,
    );
    expect(lines()).toHaveLength(0);
  });

  it("TC7: draws no line when the previous operator message has no pair, even if an older one does", () => {
    render(
      <Chat
        events={[]}
        modelChangeLine
        initialMessages={[SONNET_MEDIUM("Old"), userRow("Unstamped"), OPUS_MEDIUM()]}
      />,
    );
    expect(lines()).toHaveLength(0);
  });

  it("TC8: compares across an assistant message and a context row, and the context row draws no line", () => {
    render(
      <Chat
        events={[]}
        modelChangeLine
        initialMessages={[
          SONNET_MEDIUM(),
          { role: "assistant", content: [{ type: "text", text: "Reply" }] },
          userRow("Note", { kind: CONTEXT_KIND, model: "haiku", effort: "low" }),
          OPUS_MEDIUM(),
        ]}
      />,
    );
    expect(lines()).toHaveLength(1);
    expect(screen.getByRole("separator", { name: MODEL_TEXT })).toBeTruthy();
    expect(document.querySelector(".chat-message-context")?.querySelector(".chat-model-change-line")).toBeNull();
  });

  it("TC9: draws the line above the labelled user box", () => {
    render(
      <Chat
        events={[]}
        modelChangeLine
        speakers={speakers}
        initialMessages={[SONNET_MEDIUM(), OPUS_MEDIUM()]}
      />,
    );
    const line = screen.getByRole("separator", { name: MODEL_TEXT });
    expect(line.nextElementSibling?.textContent).toContain("Second");
    expect(line.nextElementSibling?.textContent).toContain("you");
  });

  it("TC10: shows the time of the message the line sits above with showMessageTime", () => {
    render(
      <Chat
        events={[]}
        modelChangeLine
        showMessageTime
        initialMessages={[
          userRow("First", { model: "sonnet", effort: "medium", time: TIME }),
          userRow("Second", { model: "opus", effort: "medium", time: TIME_LATER }),
        ]}
      />,
    );
    const time = screen.getByRole("separator", { name: MODEL_TEXT }).querySelector("time");
    expect(time?.getAttribute("datetime")).toBe(TIME_LATER);
    expect(time?.textContent).toBe(formatMessageTime(new Date(TIME_LATER), new Date()));
  });

  it("TC11: a user message with no line keeps today's DOM, with no wrapper", () => {
    const { unmount } = render(
      <Chat events={[]} modelChangeLine initialMessages={[OPUS_MEDIUM("Only")]} />,
    );
    const root = document.querySelector(".chat-message");
    expect(root?.className).toContain("max-w-[85%]");
    expect(root?.classList.contains("w-full")).toBe(false);
    expect(root?.querySelector(":scope > .chat-message-user")).not.toBeNull();
    expect(lines()).toHaveLength(0);
    unmount();

    render(
      <Chat
        events={[]}
        modelChangeLine
        speakers={speakers}
        initialMessages={[OPUS_MEDIUM("Only")]}
      />,
    );
    const labelledRoot = document.querySelector(".chat-message-user");
    expect(labelledRoot?.className).toContain("max-w-[78%]");
    expect(labelledRoot?.classList.contains("w-full")).toBe(false);
    expect(labelledRoot?.querySelector(":scope > .rounded-\\[10px\\]")).not.toBeNull();
  });
});

describe("ActionCard resolved row", () => {
  const TITLE = "Close the epic PROJ-1206";
  const noop = async () => {};
  const roadmap = <a href="#">See on roadmap</a>;

  it.each([
    {
      name: "applied with Undo and a link (ar1)",
      word: "Applied",
      trailing: "See on roadmap",
      card: (
        <ActionCard
          title={TITLE}
          state="applied"
          resolvedRow
          onUndo={noop}
          result={roadmap}
        />
      ),
    },
    {
      name: "undone, denied with labels.denied Undone and a link (ar2)",
      word: "Undone",
      trailing: "See on roadmap",
      card: (
        <ActionCard
          title={TITLE}
          state="denied"
          resolvedRow
          labels={{ denied: "Undone" }}
          result={roadmap}
        />
      ),
    },
    {
      name: "denied with Nothing changed (ar3)",
      word: "Denied",
      trailing: "Nothing changed",
      card: <ActionCard title={TITLE} state="denied" resolvedRow result="Nothing changed" />,
    },
  ])("draws the one-line row for $name", ({ word, trailing, card }) => {
    render(card);
    const row = screen.getByRole("group", { name: `${word}: ${TITLE}` });
    expect(row.getAttribute("data-layout")).toBe("row");
    expect(row.textContent?.split(word).length).toBe(2);
    expect(row.textContent).toContain(trailing);
  });

  it.each([
    {
      name: "applied",
      card: (
        <ActionCard
          title={TITLE}
          state="applied"
          resolvedRow
          label="Change"
          meta="05:10"
          rows={[{ label: "close_item", text: "Close PROJ-1206" }]}
          onApply={noop}
          onUndo={noop}
        >
          <p>Note body</p>
        </ActionCard>
      ),
    },
    {
      name: "denied",
      card: (
        <ActionCard
          title={TITLE}
          state="denied"
          resolvedRow
          label="Change"
          meta="05:10"
          rows={[{ label: "close_item", text: "Close PROJ-1206" }]}
          onApply={noop}
        >
          <p>Note body</p>
        </ActionCard>
      ),
    },
  ])("draws no header, rows, children or answer field for $name", ({ card }) => {
    render(card);
    const row = screen.getByRole("group", { name: /: Close the epic PROJ-1206$/ });
    expect(row.textContent).not.toContain("Change");
    expect(row.textContent).not.toContain("05:10");
    expect(row.querySelector("ul")).toBeNull();
    expect(row.textContent).not.toContain("Note body");
    expect(row.querySelector("textarea")).toBeNull();
  });

  it("draws Undo on the applied row only when onUndo is set", () => {
    const { unmount } = render(
      <ActionCard title={TITLE} state="applied" resolvedRow onUndo={noop} />,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.textContent).toBe("Undo");
    unmount();

    render(<ActionCard title={TITLE} state="applied" resolvedRow />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("draws no Undo on a denied row, even with onUndo", () => {
    render(<ActionCard title={TITLE} state="denied" resolvedRow onUndo={noop} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("runs Undo once and keeps the button locked while it runs", async () => {
    let settle!: () => void;
    const onUndo = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    render(<ActionCard title={TITLE} state="applied" resolvedRow onUndo={onUndo} />);
    const button = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;

    fireEvent.click(button);
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(onUndo).toHaveBeenCalledTimes(1);

    await act(async () => {
      settle();
    });
    expect(button.disabled).toBe(true);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("shows a rejected Undo reason in an alert inside the row", async () => {
    render(
      <ActionCard
        title={TITLE}
        state="applied"
        resolvedRow
        onUndo={async () => {
          throw new Error("Locked");
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Locked");
    expect(screen.getByRole("group", { name: `Applied: ${TITLE}` }).contains(alert)).toBe(true);
  });

  it.each([
    {
      name: "pending, default layout",
      card: (extra: { resolvedRow?: boolean }) => (
        <ActionCard title={TITLE} state="pending" onApply={noop} onDeny={noop} {...extra} />
      ),
    },
    {
      name: "pending, labelled layout",
      card: (extra: { resolvedRow?: boolean }) => (
        <ActionCard
          title={TITLE}
          state="pending"
          label="Change"
          onApply={noop}
          onDeny={noop}
          {...extra}
        />
      ),
    },
    {
      name: "refused, default layout",
      card: (extra: { resolvedRow?: boolean }) => (
        <ActionCard title={TITLE} state="refused" reason="Locked" {...extra} />
      ),
    },
    {
      name: "refused, labelled layout",
      card: (extra: { resolvedRow?: boolean }) => (
        <ActionCard title={TITLE} state="refused" label="Change" reason="Locked" {...extra} />
      ),
    },
  ])("keeps the card for $name when resolvedRow is set", ({ card }) => {
    const plain = render(card({})).container;
    const withRow = render(card({ resolvedRow: true })).container;
    const shape = (container: HTMLElement) => {
      const root = container.querySelector("[role=group]");
      return {
        className: root?.className,
        layout: root?.getAttribute("data-layout") ?? null,
        buttons: Array.from(container.querySelectorAll("button")).map((b) => b.textContent),
      };
    };
    expect(shape(withRow)).toEqual(shape(plain));
    expect(shape(withRow).layout).toBeNull();
  });
});

describe("ActionCard compact", () => {
  const TITLE = "Which token should the agent use?";
  const noop = async () => {};
  const options = [
    { id: "O1", text: "The service account", recommended: true },
    { id: "O2", text: "My personal token" },
  ];

  /** A fetch that answers the first request with `first` and every later one with `later`. */
  function twoPhaseFetch(first: object[], later: object[]): typeof fetch {
    const a = scriptedFetch(first);
    const b = scriptedFetch(later);
    let calls = 0;
    return ((url: string, init?: RequestInit) => {
      const fetch = calls === 0 ? a : b;
      calls += 1;
      return fetch(url, init);
    }) as typeof fetch;
  }

  /** The file's `Chat` harness, for a test whose second request must not draw another card. */
  function CompactChat({
    first,
    later,
    toolsByName,
  }: {
    readonly first: object[];
    readonly later: object[];
    readonly toolsByName: ComponentProps<typeof Thread>["toolsByName"];
  }) {
    const adapter = createChatAdapter({
      endpoint: () => "/api/chat",
      body: (request) => request,
      session: { load: () => null, save: () => {} },
      fetch: twoPhaseFetch(first, later),
    });
    const runtime = useLocalRuntime(adapter);
    return (
      <AssistantRuntimeProvider runtime={runtime}>
        <Thread toolsByName={toolsByName} />
      </AssistantRuntimeProvider>
    );
  }

  it("draws one chip row with the question code and no title text, option list or answer field", () => {
    render(
      <ActionCard title={TITLE} state="pending" compact question="Q1" options={options} onPick={noop} />,
    );
    const row = screen.getByRole("group", { name: TITLE });

    expect(screen.getByText("Q1")).toBeTruthy();
    expect(screen.getByText(TITLE).className).toContain("sr-only");
    expect(row.querySelector("ul")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    const chips = screen.getAllByRole("button");
    expect(chips.map((chip) => chip.textContent)).toEqual(["O1", "O2"]);
    expect(chips[0]?.className).toContain("success");
    expect(chips[1]?.className).not.toContain("success");
  });

  it("calls onPick with the chip's id when onPick is set", async () => {
    const onPick = vi.fn(async () => {});
    render(
      <ActionCard
        title={TITLE}
        state="pending"
        compact
        question="Q1"
        options={options}
        onPick={onPick}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pick O2" }));
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick).toHaveBeenCalledWith("O2");
  });

  it("sends the chip as a user message through the thread and locks the chips", async () => {
    function QuestionCard() {
      return <ActionCard title={TITLE} state="pending" compact question="Q1" options={options} />;
    }
    render(
      <CompactChat
        first={[{ type: "tool", id: "t1", name: "Ask", path: "q.md" }, DONE]}
        later={[DONE]}
        toolsByName={{ Ask: QuestionCard }}
      />,
    );
    send();
    const chip = await screen.findByRole("button", { name: "Pick O2" });
    fireEvent.click(chip);

    await waitFor(() =>
      expect(document.querySelectorAll(".chat-message-user")).toHaveLength(2),
    );
    expect(
      document.querySelectorAll(".chat-message-user")[1]?.textContent,
    ).toBe("Q1 O2");
    expect((chip as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    { state: "applied", word: "answered", result: "O1 · chip" },
    { state: "denied", word: "Denied", result: "O2 + note · your reply" },
  ] as const)("draws the one answered line for a $state question", ({ state, word, result }) => {
    render(
      <ActionCard
        title={TITLE}
        state={state}
        compact
        question="Q1"
        options={options}
        result={result}
      />,
    );
    const line = screen.getByRole("group", { name: `Q1 ${word}` });
    expect(line.textContent).toContain(result);
    expect(line.querySelectorAll("button")).toHaveLength(0);
    expect(line.querySelector("ul")).toBeNull();
  });

  it("draws the compact approval line with Deny then Approve and the call below", () => {
    render(
      <ActionCard
        title="Close the epic PROJ-1206"
        state="pending"
        compact
        onApply={noop}
        onDeny={noop}
      >
        close_item PROJ-1206
      </ActionCard>,
    );
    const line = screen.getByRole("group", { name: "Close the epic PROJ-1206" });
    expect(line.textContent).toContain("Needs your OK");
    expect(line.textContent).toContain("close_item PROJ-1206");
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Deny",
      "Approve",
    ]);
  });

  it("runs Approve once and keeps both buttons locked until the action settles", async () => {
    let settle!: () => void;
    const onApply = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    render(
      <ActionCard title="Close the epic PROJ-1206" state="pending" compact onApply={onApply} onDeny={noop} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    const running = screen.getByRole("button", { name: "Approving…" }) as HTMLButtonElement;
    expect(running.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Deny" }) as HTMLButtonElement).disabled).toBe(true);
    expect(onApply).toHaveBeenCalledTimes(1);

    await act(async () => {
      settle();
    });
    expect(running.disabled).toBe(true);
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it.each(["applied", "denied"] as const)(
    "draws the existing resolved row for an %s compact approval",
    (state) => {
      render(
        <ActionCard
          title="Close the epic PROJ-1206"
          state={state}
          compact
          onApply={noop}
          result="Nothing changed"
        />,
      );
      const word = state === "applied" ? "Applied" : "Denied";
      const row = screen.getByRole("group", { name: `${word}: Close the epic PROJ-1206` });
      expect(row.getAttribute("data-layout")).toBe("row");
      expect(row.textContent).toContain("Nothing changed");
      expect(row.querySelectorAll("button")).toHaveLength(0);
    },
  );

  it.each([
    {
      name: "approval",
      card: (
        <ActionCard
          title="Close the epic PROJ-1206"
          state="refused"
          compact
          labels={{ refused: "Expired" }}
          reason="The turn ended"
          onApply={noop}
          onDeny={noop}
        />
      ),
    },
    {
      name: "question",
      card: (
        <ActionCard
          title={TITLE}
          state="refused"
          compact
          question="Q1"
          options={options}
          labels={{ refused: "Expired" }}
          reason="The turn ended"
        />
      ),
    },
  ])("draws the closed line with the reason for a $name", ({ card }) => {
    render(card);
    const line = screen.getByRole("group");
    expect(line.textContent).toContain("Expired");
    expect(line.textContent).toContain("The turn ended");
    expect(line.querySelectorAll("button")).toHaveLength(0);
  });

  it("draws today's card unchanged for compact with onSend", () => {
    const plain = render(<ActionCard title="Gate" state="pending" onSend={noop} />);
    const plainRoot = plain.container.querySelector("[role=group]")?.className;
    plain.unmount();
    const compact = render(
      <ActionCard title="Gate" state="pending" compact onSend={noop} />,
    ).container;
    expect(compact.querySelector("[role=group]")?.className).toBe(plainRoot);
    expect(screen.getByRole("textbox", { name: "Your answer" })).toBeTruthy();
  });
});

describe("Thread userEventRow", () => {
  it.each(["warning", "success", "destructive", "muted", "primary"] as const)(
    "userEventRow draws .chat-message-event with data-tone=%s and no bubble",
    async (tone) => {
      const initialMessages = [userRow("Escalation woke the agent", { time: TIME })];
      const { unmount } = render(
        <Chat events={[]} initialMessages={initialMessages} userEventRow={() => tone} />,
      );

      const row = await screen.findByText("Escalation woke the agent");
      const eventRoot = row.closest(".chat-message-event");
      expect(eventRoot).not.toBeNull();
      expect(eventRoot?.querySelector(`[data-tone="${tone}"]`)).not.toBeNull();
      expect(eventRoot?.querySelector("time")).toBeNull();
      expect(document.querySelector(".chat-message-user")).toBeNull();
      unmount();

      render(
        <Chat
          events={[]}
          showMessageTime
          initialMessages={initialMessages}
          userEventRow={() => tone}
        />,
      );
      const timedRow = await screen.findByText("Escalation woke the agent");
      const timedEventRoot = timedRow.closest(".chat-message-event");
      expect(timedEventRoot).not.toBeNull();
      expect(timedEventRoot?.querySelector("time")).not.toBeNull();
    },
  );

  it.each([
    { name: "plain", speakers: undefined },
    { name: "speakers", speakers: { user: "You", assistant: "Agent" } },
  ])(
    "userEventRow draws toned rows as events and null rows as bubbles in $name layout",
    async ({ speakers }) => {
      render(
        <Chat
          events={[]}
          speakers={speakers}
          initialMessages={[
            userRow("ctx", { kind: CONTEXT_KIND }),
            userRow("woke"),
            userRow("hello"),
          ]}
          userEventRow={(message) =>
            message.content.some(
              (p) => p.type === "text" && (p.text === "woke" || p.text === "ctx"),
            )
              ? "warning"
              : null
          }
        />,
      );

      const ctxEl = await screen.findByText("ctx");
      expect(ctxEl.closest(".chat-message-context")).not.toBeNull();
      expect(ctxEl.closest(".chat-message-event")).toBeNull();

      const wokeEl = await screen.findByText("woke");
      const wokeEvent = wokeEl.closest(".chat-message-event");
      expect(wokeEvent).not.toBeNull();
      expect(wokeEvent?.textContent).not.toContain("You");
      expect(wokeEl.closest(".chat-message-user")).toBeNull();

      const helloEl = await screen.findByText("hello");
      const helloBubble = helloEl.closest(".chat-message-user");
      expect(helloBubble).not.toBeNull();
      if (speakers) {
        expect(helloEl.closest(".chat-message")?.textContent).toContain("You");
      }
    },
  );
});
