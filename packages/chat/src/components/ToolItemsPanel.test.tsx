// @vitest-environment jsdom
import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  checklistStatus,
  latestToolItems,
  parseToolItems,
  todoWriteItems,
  ToolItemsPanel,
  toolItemsSummary,
  type MessageLike,
  type ToolChecklistItem,
  type ToolChecklistLabels,
  type ToolItem,
  type ToolItemsPanelConfig,
} from "./ToolItemsPanel";

/** An assistant message whose parts are the given tool calls, in order. */
function assistant(...calls: { name: string; input?: unknown }[]): MessageLike {
  return {
    content: calls.map((call) => ({
      type: "tool-call",
      toolName: call.name,
      args: call.input === undefined ? {} : { input: call.input },
    })),
  };
}

const SCOPE = "Scope";
const SCOPE_A = { items: [{ title: "Search", status: "in_scope" }] };
const SCOPE_B = { items: [{ title: "Export", status: "deferred", note: "Later" }] };

describe("parseToolItems", () => {
  it("TC1: maps a valid items list, keeping the note", () => {
    expect(
      parseToolItems({ items: [{ title: "Search", status: "in_scope", note: "n" }] }),
    ).toEqual([{ title: "Search", status: "in_scope", note: "n" }]);
  });

  it("TC2: an empty items list is a valid empty list", () => {
    expect(parseToolItems({ items: [] })).toEqual([]);
  });

  it("TC3: a non-object input, null and an array give null", () => {
    expect(parseToolItems(undefined)).toBeNull();
    expect(parseToolItems(null)).toBeNull();
    expect(parseToolItems("x")).toBeNull();
    expect(parseToolItems([])).toBeNull();
  });

  it("TC4: an object without an items array gives null", () => {
    expect(parseToolItems({})).toBeNull();
    expect(parseToolItems({ items: "x" })).toBeNull();
  });

  it("TC5: an entry without a string title or a string status is dropped, the others kept", () => {
    expect(
      parseToolItems({
        items: [
          { status: "in_scope" },
          { title: "Bad status", status: 3 },
          { title: "Kept", status: "done" },
          null,
        ],
      }),
    ).toEqual([{ title: "Kept", status: "done" }]);
  });

  it("TC6: a note that is not a string is dropped, and the item is kept", () => {
    expect(parseToolItems({ items: [{ title: "A", status: "s", note: 5 }] })).toEqual([
      { title: "A", status: "s" },
    ]);
  });
});

describe("todoWriteItems", () => {
  it("TC1: maps content to title and keeps status, with no note for a pending todo", () => {
    expect(
      todoWriteItems({
        todos: [{ content: "Write tests", status: "pending", activeForm: "Writing tests" }],
      }),
    ).toEqual([{ title: "Write tests", status: "pending" }]);
  });

  it("TC2: activeForm is the note while the todo is in_progress", () => {
    expect(
      todoWriteItems({
        todos: [{ content: "Write tests", status: "in_progress", activeForm: "Writing tests" }],
      }),
    ).toEqual([{ title: "Write tests", status: "in_progress", note: "Writing tests" }]);
  });

  it("TC3: a completed todo has no note", () => {
    expect(
      todoWriteItems({
        todos: [{ content: "Write tests", status: "completed", activeForm: "Writing tests" }],
      }),
    ).toEqual([{ title: "Write tests", status: "completed" }]);
  });

  it("TC4: a non-object input, or todos that is not an array, gives null", () => {
    expect(todoWriteItems({})).toBeNull();
    expect(todoWriteItems({ todos: "x" })).toBeNull();
    expect(todoWriteItems("x")).toBeNull();
    expect(todoWriteItems(null)).toBeNull();
  });

  it("TC5: a todo without string content is dropped", () => {
    expect(
      todoWriteItems({
        todos: [
          { status: "pending", activeForm: "x" },
          { content: "Kept", status: "pending" },
        ],
      }),
    ).toEqual([{ title: "Kept", status: "pending" }]);
  });
});

describe("latestToolItems", () => {
  it("TC1: the list of the later message wins over an earlier one", () => {
    const messages = [assistant({ name: SCOPE, input: SCOPE_A }), assistant({ name: SCOPE, input: SCOPE_B })];

    expect(latestToolItems(messages, SCOPE, parseToolItems)).toEqual([
      { title: "Export", status: "deferred", note: "Later" },
    ]);
  });

  it("TC2: within one message, the later part wins", () => {
    const messages = [assistant({ name: SCOPE, input: SCOPE_A }, { name: SCOPE, input: SCOPE_B })];

    expect(latestToolItems(messages, SCOPE, parseToolItems)).toEqual([
      { title: "Export", status: "deferred", note: "Later" },
    ]);
  });

  it("TC3: a newer call of another tool is ignored", () => {
    const messages = [assistant({ name: SCOPE, input: SCOPE_A }, { name: "Read" })];

    expect(latestToolItems(messages, SCOPE, parseToolItems)).toEqual([
      { title: "Search", status: "in_scope" },
    ]);
  });

  it("TC4: a newest matching call with no input is skipped for the older list", () => {
    const messages = [assistant({ name: SCOPE, input: SCOPE_A }), assistant({ name: SCOPE })];

    expect(latestToolItems(messages, SCOPE, parseToolItems)).toEqual([
      { title: "Search", status: "in_scope" },
    ]);
  });

  it("TC5: a newest matching call that maps to null is skipped for the older list", () => {
    const messages = [assistant({ name: SCOPE, input: SCOPE_A }), assistant({ name: SCOPE, input: { nope: 1 } })];

    expect(latestToolItems(messages, SCOPE, parseToolItems)).toEqual([
      { title: "Search", status: "in_scope" },
    ]);
  });

  it("TC6: no matching call gives null", () => {
    expect(latestToolItems([assistant({ name: "Read" })], SCOPE, parseToolItems)).toBeNull();
    expect(latestToolItems([], SCOPE, parseToolItems)).toBeNull();
  });
});

/** A runtime whose thread starts with the given messages. The panel reads it through the provider. */
function PanelWith({
  messages,
  config,
}: {
  readonly messages: MessageLike[];
  readonly config: ToolItemsPanelConfig;
}) {
  const runtime = useLocalRuntime(
    { run: async function* () {} },
    {
      initialMessages: messages.map((message) => ({
        role: "assistant" as const,
        content: message.content.map((part, index) => ({
          type: "tool-call" as const,
          toolCallId: `t${index}`,
          toolName: part.toolName ?? "",
          args: (part.args ?? {}) as Record<string, never>,
          argsText: "{}",
          result: "done",
        })),
      })),
    },
  );
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ToolItemsPanel config={config} />
    </AssistantRuntimeProvider>
  );
}

const PANEL: ToolItemsPanelConfig = {
  toolName: SCOPE,
  title: "Scope",
  statusLabels: { in_scope: "In scope" },
};

describe("ToolItemsPanel", () => {
  it("TC1: a row shows the mapped status label and data-status", () => {
    const { container } = render(
      <PanelWith messages={[assistant({ name: SCOPE, input: SCOPE_A })]} config={PANEL} />,
    );

    const row = container.querySelector('[data-status="in_scope"]');
    expect(row?.textContent).toContain("In scope");
    expect(row?.textContent).toContain("Search");
  });

  it("TC2: a status with no label entry shows the raw status", () => {
    const { container } = render(
      <PanelWith messages={[assistant({ name: SCOPE, input: SCOPE_B })]} config={PANEL} />,
    );

    expect(container.querySelector('[data-status="deferred"]')?.textContent).toContain("deferred");
  });

  it("TC3: a note shows when set, and no note element when it is not", () => {
    const { container } = render(
      <PanelWith
        messages={[
          assistant({
            name: SCOPE,
            input: { items: [{ title: "A", status: "in_scope", note: "Full text" }, { title: "B", status: "in_scope" }] },
          }),
        ]}
        config={PANEL}
      />,
    );

    expect(screen.getByText("Full text")).toBeTruthy();
    const rows = container.querySelectorAll("[data-status]");
    expect(rows).toHaveLength(2);
    expect(rows[1]?.textContent).not.toContain("Full text");
  });

  it("TC4: clicking the header collapses the list and keeps the header", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: SCOPE_A })]} config={PANEL} />);

    const header = screen.getByRole("button", { name: /Scope/ });
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Search")).toBeTruthy();

    fireEvent.click(header);

    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Search")).toBeNull();
    expect(screen.getByRole("button", { name: /Scope/ }).textContent).toContain("1");
  });

  it("TC5: renders nothing when no matching call gives a list", () => {
    const { container } = render(
      <PanelWith messages={[assistant({ name: "Read" })]} config={PANEL} />,
    );

    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toBe("");
  });
});

const BOARD_LABELS = { in_scope: "In scope", open: "Open", out_of_scope: "Out of scope" };
const BOARD_ITEMS: ToolItem[] = [
  { title: "Export", status: "in_scope" },
  { title: "Search", status: "open", note: "Waiting on the index" },
  { title: "Shut down the Plane server", status: "out_of_scope" },
  { title: "Sync", status: "in_scope" },
  { title: "Retry", status: "in_scope" },
];

describe("toolItemsSummary", () => {
  it("TC1: counts each status in the key order of statusLabels, lowercased", () => {
    expect(toolItemsSummary(BOARD_ITEMS, BOARD_LABELS)).toBe(
      "3 in scope · 1 open · 1 out of scope",
    );
  });

  it("TC2: a status with zero items is left out", () => {
    const items: ToolItem[] = [{ title: "a", status: "open" }];
    expect(toolItemsSummary(items, BOARD_LABELS)).toBe("1 open");
  });

  it("TC3: a status not in statusLabels comes after the labelled ones, in first-seen order", () => {
    const items: ToolItem[] = [
      { title: "a", status: "deferred" },
      { title: "b", status: "in_scope" },
      { title: "c", status: "blocked" },
      { title: "d", status: "deferred" },
    ];
    expect(toolItemsSummary(items, BOARD_LABELS)).toBe("1 in scope · 2 deferred · 1 blocked");
  });

  it("TC4: without statusLabels, the raw statuses are lowercased in first-seen order", () => {
    const items: ToolItem[] = [
      { title: "a", status: "Done" },
      { title: "b", status: "pending" },
      { title: "c", status: "Done" },
    ];
    expect(toolItemsSummary(items)).toBe("2 done · 1 pending");
  });

  it("TC5: a label is lowercased, so 'API ready' reads 'api ready'", () => {
    const items: ToolItem[] = [{ title: "a", status: "ready" }];
    expect(toolItemsSummary(items, { ready: "API ready" })).toBe("1 api ready");
  });

  it("gives an empty string for no items", () => {
    expect(toolItemsSummary([], BOARD_LABELS)).toBe("");
  });
});

describe("ToolItemsPanel side placement", () => {
  const SIDE: ToolItemsPanelConfig = {
    toolName: SCOPE,
    title: "Discussed",
    statusLabels: BOARD_LABELS,
    placement: "side",
    struckStatuses: ["out_of_scope"],
    statusIcons: {
      in_scope: <svg data-testid="icon-in-scope" aria-hidden="true" />,
      out_of_scope: <svg data-testid="icon-out" aria-hidden="true" />,
    },
  };
  const BOARD_CALL = { items: BOARD_ITEMS };

  it("TC5: each row with an icon is a role=img named by its status label", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: BOARD_CALL })]} config={SIDE} />);
    expect(screen.getAllByRole("img", { name: "In scope" })).toHaveLength(3);
    expect(screen.getAllByRole("img", { name: "In scope" })[0]?.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("img", { name: "Out of scope" })).toBeTruthy();
  });

  it("TC6: a status with no icon shows its label as text in the icon's place", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: BOARD_CALL })]} config={SIDE} />);
    const open = document.querySelector('li[data-status="open"]');
    expect(open?.querySelector("[role=img]")).toBeNull();
    expect(open?.firstElementChild?.textContent).toBe("Open");
  });

  it("TC7: a struck status's title has line-through and muted classes; others do not", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: BOARD_CALL })]} config={SIDE} />);
    const struck = screen.getByText("Shut down the Plane server");
    expect(struck.classList.contains("line-through")).toBe(true);
    expect(struck.classList.contains("text-muted-foreground")).toBe(true);
    const plain = screen.getByText("Export");
    expect(plain.classList.contains("line-through")).toBe(false);
  });

  it("TC8: an item with a note has a second muted line; without one it has none", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: BOARD_CALL })]} config={SIDE} />);
    const note = screen.getByText("Waiting on the index");
    expect(note.classList.contains("text-muted-foreground")).toBe(true);
    const row = document.querySelector('li[data-status="in_scope"]');
    expect(row?.querySelectorAll("span.text-xs").length).toBe(0);
  });

  it("draws the summary line and the aside named by the title", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: BOARD_CALL })]} config={SIDE} />);
    expect(screen.getByRole("complementary", { name: "Discussed" })).toBeTruthy();
    expect(document.querySelector(".chat-items-summary")?.textContent).toBe(
      "3 in scope · 1 open · 1 out of scope",
    );
    expect(document.querySelector(".chat-items-panel")?.classList.contains("w-[300px]")).toBe(true);
  });

  it("TC9: collapse shows a rail named 'Discussed · 5', and expand brings the list back", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: BOARD_CALL })]} config={SIDE} />);

    fireEvent.click(screen.getByRole("button", { name: "Collapse Discussed" }));

    const rail = screen.getByRole("button", { name: "Discussed · 5" });
    expect(rail.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Export")).toBeNull();
    expect(document.querySelector(".chat-items-panel")?.classList.contains("w-12")).toBe(true);

    fireEvent.click(rail);

    expect(screen.getByRole("button", { name: "Collapse Discussed" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
    expect(screen.getByText("Export")).toBeTruthy();
  });

  it("TC10: draws nothing when no call gives a list", () => {
    const { container } = render(
      <PanelWith messages={[assistant({ name: "Read" })]} config={SIDE} />,
    );
    expect(container.textContent).toBe("");
    expect(container.querySelector("aside")).toBeNull();
  });

  it("TC11: first render leaves focus alone; a keyboard toggle moves focus to the toggle that replaces the focused one", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: BOARD_CALL })]} config={SIDE} />);
    expect(document.activeElement).toBe(document.body);

    const header = screen.getByRole("button", { name: "Collapse Discussed" });
    header.focus();
    fireEvent.click(header);

    const rail = screen.getByRole("button", { name: "Discussed · 5" });
    expect(document.activeElement).toBe(rail);
    expect(rail.getAttribute("aria-expanded")).toBe("false");
    const asideId = rail.getAttribute("aria-controls") ?? "";
    expect(asideId).not.toBe("");
    expect(document.getElementById(asideId)).toBe(
      screen.getByRole("complementary", { name: "Discussed" }),
    );

    fireEvent.click(rail);

    const collapse = screen.getByRole("button", { name: "Collapse Discussed" });
    expect(document.activeElement).toBe(collapse);
    expect(collapse.getAttribute("aria-controls")).toBe(asideId);
  });
});

/** The Before Apply labels of a custom review board, as the app passes them. */
const CHECK_LABELS: ToolChecklistLabels = {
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

/** A checklist item with the given mark and no note, for the status rules. */
function check(
  id: string,
  mark: ToolChecklistItem["mark"],
  extra: Partial<ToolChecklistItem> = {},
): ToolChecklistItem {
  return { id, title: `Item ${id}`, mark, ...extra };
}

/** The seven items of the Unticked board, all unmarked and none blocking. */
const UNTICKED_BOARD = ["C1", "C2", "C3", "C4", "C6", "C7", "C8"].map((id) => check(id, "unmarked"));

describe("checklistStatus", () => {
  it("TC1: the Unticked board reads '0 of 7 marked', muted", () => {
    expect(checklistStatus(UNTICKED_BOARD, CHECK_LABELS)).toEqual({
      text: "0 of 7 marked",
      tone: "muted",
    });
  });

  it("TC2: the Ticked board (C2, C6 ticked) reads '2 of 7 marked', muted", () => {
    const items = UNTICKED_BOARD.map((item) =>
      item.id === "C2" || item.id === "C6" ? { ...item, mark: "ticked" as const } : item,
    );
    expect(checklistStatus(items, CHECK_LABELS)).toEqual({ text: "2 of 7 marked", tone: "muted" });
  });

  it("TC3: the AllMarked board (5 ticked, 2 na) reads 'Ready to propose', success", () => {
    const items = [
      check("C1", "ticked"),
      check("C2", "ticked"),
      check("C3", "ticked"),
      check("C4", "na"),
      check("C6", "ticked"),
      check("C7", "ticked"),
      check("C8", "na"),
    ];
    expect(checklistStatus(items, CHECK_LABELS)).toEqual({
      text: "Ready to propose",
      tone: "success",
    });
  });

  it("TC4: the Blocked board (C3 unmarked and blocking, C7 refused) reads '2 block the shape', warning", () => {
    const items = [
      check("C1", "ticked"),
      check("C2", "ticked"),
      check("C3", "unmarked", { blocks: true }),
      check("C4", "na"),
      check("C6", "ticked"),
      check("C7", "refused"),
      check("C8", "na"),
    ];
    expect(checklistStatus(items, CHECK_LABELS)).toEqual({
      text: "2 block the shape",
      tone: "warning",
    });
  });

  it("TC5: one refused item among ticked ones reads '1 blocks the shape', warning", () => {
    const items = [check("C1", "ticked"), check("C2", "ticked"), check("C3", "refused")];
    expect(checklistStatus(items, CHECK_LABELS)).toEqual({
      text: "1 blocks the shape",
      tone: "warning",
    });
  });

  it("TC6: blocks on a ticked or N/A item is ignored, so the list still reads ready", () => {
    const items = [check("C1", "ticked", { blocks: true }), check("C2", "na", { blocks: true })];
    expect(checklistStatus(items, CHECK_LABELS)).toEqual({
      text: "Ready to propose",
      tone: "success",
    });
  });

  it("TC7: an empty list reads '0 of 0 marked', muted", () => {
    expect(checklistStatus([], CHECK_LABELS)).toEqual({ text: "0 of 0 marked", tone: "muted" });
  });
});

/** The Discussed side panel with a checklist, as the app passes it. */
const CHECK_SIDE: ToolItemsPanelConfig = {
  toolName: SCOPE,
  title: "Discussed",
  statusLabels: BOARD_LABELS,
  placement: "side",
  checklist: {
    labels: CHECK_LABELS,
    items: [
      check("C1", "unmarked", { note: "3 topics open" }),
      check("C2", "ticked", { note: "Approve the board.", source: "you, 14:02" }),
      check("C3", "unmarked", { blocks: true }),
      check("C4", "na", { note: "Nothing was moved out of v1." }),
      check("C7", "refused", { note: "quote not found" }),
    ],
  },
};

/** The note line of a checklist row, or null when the row has none. */
function noteOf(row: Element | null): string | null {
  const column = row?.lastElementChild;
  return column && column.children.length === 2 ? (column.children[1]?.textContent ?? null) : null;
}

describe("ToolItemsPanel checklist", () => {
  it("TC1: a ticked row shows the icon, its quote and source, and data-mark", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: { items: BOARD_ITEMS } })]} config={CHECK_SIDE} />);
    expect(screen.getByRole("img", { name: "Ticked" })).toBeTruthy();
    const row = document.querySelector('li[data-mark="ticked"]');
    expect(noteOf(row)).toBe("“Approve the board.” · you, 14:02");
  });

  it("TC2: an N/A row shows the icon and the N/A note", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: { items: BOARD_ITEMS } })]} config={CHECK_SIDE} />);
    expect(screen.getByRole("img", { name: "Not applicable" })).toBeTruthy();
    expect(noteOf(document.querySelector('li[data-mark="na"]'))).toBe(
      "N/A · Nothing was moved out of v1.",
    );
  });

  it("TC3: an unmarked row shows 'Not marked' without a note, or its own note when set", () => {
    render(
      <PanelWith
        messages={[]}
        config={{
          ...CHECK_SIDE,
          checklist: {
            labels: CHECK_LABELS,
            items: [check("C5", "unmarked"), check("C1", "unmarked", { note: "3 topics open" })],
          },
        }}
      />,
    );
    const rows = document.querySelectorAll('li[data-mark="unmarked"]');
    expect(screen.getAllByRole("img", { name: "Not marked" })).toHaveLength(2);
    expect(noteOf(rows[0] ?? null)).toBe("Not marked");
    expect(noteOf(rows[1] ?? null)).toBe("3 topics open");
  });

  it("TC4: a blocking unmarked row reads 'Blocks the shape · not marked' in the warning tone", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: { items: BOARD_ITEMS } })]} config={CHECK_SIDE} />);
    const row = document.querySelector('li[data-mark="unmarked"][data-blocks="true"]');
    expect(screen.getAllByRole("img", { name: "Blocks the shape" })).toHaveLength(2);
    expect(noteOf(row)).toBe("Blocks the shape · not marked");
    expect(row?.querySelector(".text-xs")?.classList.contains("text-[color:var(--warning,var(--primary))]")).toBe(true);
  });

  it("TC5: a refused row reads 'Blocks the shape · tick refused, quote not found' in the warning tone", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: { items: BOARD_ITEMS } })]} config={CHECK_SIDE} />);
    const row = document.querySelector('li[data-mark="refused"]');
    expect(noteOf(row)).toBe("Blocks the shape · tick refused, quote not found");
    expect(row?.querySelector(".text-xs")?.classList.contains("text-[color:var(--warning,var(--primary))]")).toBe(true);
  });

  it("TC6: the item id renders in a mono span before the title", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: { items: BOARD_ITEMS } })]} config={CHECK_SIDE} />);
    const id = screen.getByText("C2");
    expect(id.classList.contains("font-mono")).toBe(true);
    expect(id.nextSibling?.textContent).toBe("Item C2");
  });

  it("TC7: the header shows 'Before Apply' and the status text with its tone class", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: { items: BOARD_ITEMS } })]} config={CHECK_SIDE} />);
    expect(screen.getByText("Before Apply")).toBeTruthy();
    const status = screen.getByText("2 block the shape");
    expect(status.classList.contains("text-[color:var(--warning,var(--primary))]")).toBe(true);
  });

  it("TC8: with a topic list, the 'Topics' heading comes before the topic summary", () => {
    render(<PanelWith messages={[assistant({ name: SCOPE, input: { items: BOARD_ITEMS } })]} config={CHECK_SIDE} />);
    const heading = screen.getByText("Topics");
    const summary = document.querySelector(".chat-items-summary");
    expect(heading.compareDocumentPosition(summary as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.textContent).toBe("Topics");
  });

  it("TC9: with no matching tool call, the aside draws with count 0 and no Topics heading", () => {
    render(<PanelWith messages={[assistant({ name: "Read" })]} config={CHECK_SIDE} />);
    expect(screen.getByRole("complementary", { name: "Discussed" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Discussed/ }).textContent).toContain("0");
    expect(screen.queryByText("Topics")).toBeNull();
    expect(document.querySelector(".chat-items-summary")).toBeNull();
    expect(document.querySelectorAll("[data-status]")).toHaveLength(0);
  });

  it("TC10: placement 'top' ignores the checklist and draws nothing with no list", () => {
    const { container } = render(
      <PanelWith messages={[assistant({ name: "Read" })]} config={{ ...CHECK_SIDE, placement: "top" }} />,
    );
    expect(container.textContent).toBe("");
    expect(document.querySelector(".chat-items-checklist")).toBeNull();
  });

  it("TC11: a checklist with no items draws the header at '0 of 0 marked' and no list", () => {
    render(
      <PanelWith
        messages={[]}
        config={{ ...CHECK_SIDE, checklist: { labels: CHECK_LABELS, items: [] } }}
      />,
    );
    expect(screen.getByText("0 of 0 marked")).toBeTruthy();
    expect(document.querySelector(".chat-items-checklist")).toBeNull();
  });
});
