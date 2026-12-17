import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "./App";
import { PROPOSE_SCRIPT, scriptedFetch } from "./scripted-chat";

describe("App", () => {
  it("switches to Nord in Dark mode and stores it under the playground prefix", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    fireEvent.click(screen.getByRole("option", { name: "Nord" }));

    expect(document.documentElement.dataset.theme).toBe("nord");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("playground.theme.dark")).toBe("nord");
  });

  it("streams the scripted reply and shows its tool lines", async () => {
    render(<App chatFetch={scriptedFetch(0)} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Tidy the note" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    // The reply streams through smooth text. On a busy CI runner it takes over the 1s default.
    expect(
      await screen.findByText("The edit failed, so the note is unchanged.", {}, { timeout: 10_000 }),
    ).toBeTruthy();
    expect(document.querySelector('.chat-tool[data-status="done"]')).not.toBeNull();
    expect(document.querySelector('.chat-tool[data-status="failed"]')).not.toBeNull();
  }, 15_000);

  it("sends a report and shows the thanks line", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
    fireEvent.change(screen.getByLabelText("Details"), { target: { value: "The chart is blank" } });
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));

    expect(await screen.findByText("Thanks. We received your feedback.")).toBeTruthy();
  });
});

describe("Labelled thread", () => {
  /** Switches to the labelled thread and returns its panel. Its replies are fast in tests (R4). */
  function openLabelled() {
    render(<App labelledChatFetch={scriptedFetch(0, PROPOSE_SCRIPT)} />);
    fireEvent.click(screen.getByRole("button", { name: "Labelled thread" }));
    return within(screen.getByTestId("labelled-panel"));
  }

  it("drops the composer for Read-only", () => {
    const panel = openLabelled();
    expect(panel.getByLabelText("Ask the agent")).toBeTruthy();

    fireEvent.click(panel.getByLabelText("Read-only"));

    expect(panel.queryByLabelText("Ask the agent")).toBeNull();
  });

  it("shows the running notice and disables the composer until its Stop clears both", async () => {
    const panel = openLabelled();

    fireEvent.click(panel.getByLabelText("Running elsewhere"));

    expect(panel.getByLabelText("Ask the agent").matches(":disabled")).toBe(true);
    const notice = within(
      panel.getByText("A turn runs elsewhere.", { exact: false }).parentElement as HTMLElement,
    );
    expect(notice.getByText("A turn runs elsewhere.", { exact: false }).textContent).toContain(
      "Started ",
    );
    fireEvent.click(notice.getByRole("button", { name: "Stop" }));
    expect(notice.getByRole("button", { name: "Stopping…" }).hasAttribute("disabled")).toBe(true);
    await waitFor(
      () => expect(panel.queryByText("A turn runs elsewhere.", { exact: false })).toBeNull(),
      { timeout: 3000 },
    );
    expect(panel.getByLabelText("Ask the agent").matches(":disabled")).toBe(false);
    expect(panel.getByLabelText("Running elsewhere", { selector: "input" })).toHaveProperty(
      "checked",
      false,
    );
  });

  it("shows the running notice as a header strip when Header strip is checked", () => {
    const panel = openLabelled();

    fireEvent.click(panel.getByLabelText("Running elsewhere"));
    fireEvent.click(panel.getByLabelText("Header strip"));

    const notice = panel.getByText("A turn runs elsewhere.", { exact: false }).parentElement;
    expect(notice?.classList.contains("border-b")).toBe(true);
    expect(notice?.querySelector("button")?.textContent).toBe("Stop");
  });

  it("shows the replying card for a starting turn and removes it when unchecked", () => {
    const panel = openLabelled();

    fireEvent.click(panel.getByLabelText("Starting turn"));
    expect(panel.getByText("Agent · replying")).toBeTruthy();

    fireEvent.click(panel.getByLabelText("Starting turn"));
    expect(panel.queryByText("Agent · replying")).toBeNull();
  });

  it("shows the skeleton while restoring", () => {
    const panel = openLabelled();

    fireEvent.click(panel.getByLabelText("Restoring"));

    expect(panel.getByRole("status", { name: "Loading the chat" })).toBeTruthy();
  });

  it("shows the context row as a collapsed details and the bubble, each with a time", () => {
    const panel = openLabelled();

    fireEvent.click(panel.getByRole("button", { name: "Load context rows" }));

    expect(panel.getByText("Note: the intro is long.", { exact: false })).toBeTruthy();
    expect(panel.getByText("Shorten the intro.")).toBeTruthy();
    expect(document.querySelector("details")).not.toBeNull();
    expect(screen.getByTestId("labelled-panel").querySelectorAll("time")).toHaveLength(2);
  });

  it("merges the two context rows into one row with a line per text", () => {
    const panel = openLabelled();

    fireEvent.click(panel.getByRole("button", { name: "Load context rows" }));

    expect(panel.getAllByText("Context sent to agent")).toHaveLength(1);
    const lines = Array.from(document.querySelectorAll("details p"), (line) => line.textContent);
    expect(lines).toEqual(["Note: the intro is long.", "Note: the Edit step needs a path."]);
  });

  it("re-attaches to the running reply through the follow GET", async () => {
    const panel = openLabelled();

    fireEvent.click(panel.getByRole("button", { name: "Re-attach" }));

    expect(await panel.findByText("Summarise the note.")).toBeTruthy();
    expect(
      await panel.findByText("Picked up the running reply after the reload.", {}, { timeout: 10_000 }),
    ).toBeTruthy();
  }, 15_000);

  it("draws the Propose tool as a card below the reply card", async () => {
    const panel = openLabelled();

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "Retitle the note" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));

    const card = await panel.findByTestId("propose-card", {}, { timeout: 10_000 });
    expect(card.closest(".chat-message-card")).toBeNull();
    expect(card.closest(".chat-message-assistant")).not.toBeNull();
  }, 15_000);

  it.each([
    ["Compact", "Compacted automatically near the context limit · the agent continues from a summary"],
    ["Idle compact", "Compacted while idle, before the cache expired · the agent continues from a summary"],
  ])("draws the compact marker after the earlier turns when %s is clicked", async (button, text) => {
    const panel = openLabelled();
    fireEvent.click(panel.getByRole("button", { name: button }));

    const marker = await panel.findByRole("separator", {}, { timeout: 10_000 });
    expect(marker.getAttribute("aria-label")).toBe(text);
  }, 15_000);

  it("draws the model change line when Model change is clicked", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByRole("button", { name: "Model change" }));

    const line = await panel.findByRole("separator", { name: /^Model changed from/ });
    expect(line.getAttribute("aria-label")).toMatch(/^Model changed from/);
  });
});

describe("Playground controls", () => {
  /** Switches to the labelled thread and returns its panel. */
  function openLabelled() {
    render(<App labelledChatFetch={scriptedFetch(0, PROPOSE_SCRIPT)} />);
    fireEvent.click(screen.getByRole("button", { name: "Labelled thread" }));
    return within(screen.getByTestId("labelled-panel"));
  }

  it("shows the model and effort selects when Model picker is checked", () => {
    const panel = openLabelled();
    expect(panel.queryByLabelText("Model")).toBeNull();

    fireEvent.click(panel.getByLabelText("Model picker"));

    expect((panel.getByLabelText("Model") as HTMLSelectElement).value).toBe("opus");
    expect((panel.getByLabelText("Effort") as HTMLSelectElement).value).toBe("low");
  });

  it("shows the chat total, and it goes up after a finished turn", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Chat total"));
    expect(panel.getByText("opus · low effort · 0 tokens · $0.00")).toBeTruthy();

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "Retitle the note" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(panel.getByText("opus · low effort · 1.2k tokens · $0.37")).toBeTruthy(), {
      timeout: 10_000,
    });
  }, 15_000);

  it("shows the Discussed side panel with its summary and the struck out-of-scope row", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Items panel"));
    fireEvent.change(panel.getByLabelText("Items source"), { target: { value: "discussed" } });

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "List what we discussed" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));

    expect(await panel.findByText("Shut down the legacy tracker server", {}, { timeout: 10_000 })).toBeTruthy();
    expect(panel.getByRole("complementary", { name: "Discussed" })).toBeTruthy();
    expect(panel.getByText("3 in scope · 1 open · 1 out of scope")).toBeTruthy();
    expect(panel.getByText("Shut down the legacy tracker server").classList.contains("line-through")).toBe(true);
  }, 15_000);

  it("draws the Before Apply checklist in the Discussed panel for each Checklist value", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Items panel"));
    expect((panel.getByLabelText("Checklist") as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(panel.getByLabelText("Items source"), { target: { value: "discussed" } });
    expect((panel.getByLabelText("Checklist") as HTMLSelectElement).disabled).toBe(false);

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "List what we discussed" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));
    expect(await panel.findByText("Shut down the legacy tracker server", {}, { timeout: 10_000 })).toBeTruthy();

    expect(panel.queryByText("Before Apply")).toBeNull();
    fireEvent.change(panel.getByLabelText("Checklist"), { target: { value: "unticked" } });
    expect(panel.getByText("0 of 7 marked")).toBeTruthy();
    fireEvent.change(panel.getByLabelText("Checklist"), { target: { value: "ticked" } });
    expect(panel.getByText("2 of 7 marked")).toBeTruthy();
    fireEvent.change(panel.getByLabelText("Checklist"), { target: { value: "allMarked" } });
    expect(panel.getByText("Ready to propose")).toBeTruthy();
    fireEvent.change(panel.getByLabelText("Checklist"), { target: { value: "blocked" } });
    expect(panel.getByText("2 block the shape")).toBeTruthy();
    fireEvent.change(panel.getByLabelText("Checklist"), { target: { value: "off" } });
    expect(panel.queryByText("Before Apply")).toBeNull();
    expect(panel.getByText("3 in scope · 1 open · 1 out of scope")).toBeTruthy();
  }, 15_000);

  it("draws the chat total in the header, and not in the thread, when Total in header is checked", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Chat total"));
    fireEvent.click(panel.getByLabelText("Total in header"));

    const header = panel.getByTitle("This chat so far");
    expect(header.textContent).toBe("opus · low effort · 0 tokens · $0.00");
    expect(document.querySelector('[data-testid="labelled-panel"] .chat-total')).toBeNull();

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "Retitle the note" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));

    await waitFor(
      () => expect(panel.getByTitle("This chat so far").textContent).toBe("opus · low effort · 1.2k tokens · $0.37"),
      { timeout: 10_000 },
    );
  }, 15_000);

  it("shows the empty template when Empty template is checked", () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Empty template"));
    expect(panel.getByText("Name the note.", { exact: false })).toBeTruthy();
    expect(panel.queryByText("Send a message to start.")).toBeNull();
  });

  it("shows the items panel from a named tool call when Items panel is checked", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Items panel"));

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "List the features" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));

    expect(await panel.findByText("Full-text search", {}, { timeout: 10_000 })).toBeTruthy();
    expect(document.querySelector('.chat-items-panel [data-status="in_scope"]')).not.toBeNull();
    expect(panel.getByText("Titles first, then bodies")).toBeTruthy();
  }, 15_000);

  it("shows the TodoWrite list when the items source is TodoWrite", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Items panel"));
    fireEvent.change(panel.getByLabelText("Items source"), { target: { value: "todo" } });

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "Update the todos" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));

    expect(await panel.findByText("Draft the outline", {}, { timeout: 10_000 })).toBeTruthy();
    expect(panel.getByText("Doing")).toBeTruthy();
    expect(panel.getByText("Writing the intro")).toBeTruthy();
  }, 15_000);

  it("uses the compact density when Compact is checked", () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByLabelText("Compact"));
    expect(
      screen.getByTestId("labelled-panel").querySelector(".chat-thread")?.getAttribute("data-density"),
    ).toBe("compact");
  });

  it("draws the action card, applies it, and then offers Undo", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByRole("button", { name: "Action card" }));

    fireEvent.click(await panel.findByRole("button", { name: "Apply" }));
    expect(panel.getByRole("button", { name: "Applying…" })).toBeTruthy();
    expect(await panel.findByText("Applied", {}, { timeout: 10_000 })).toBeTruthy();
    expect(panel.getByRole("button", { name: "Undo" })).toBeTruthy();
  }, 15_000);

  it("loads a pending action card again after the last one was decided", async () => {
    const panel = openLabelled();
    fireEvent.click(panel.getByRole("button", { name: "Action card" }));

    fireEvent.click(await panel.findByRole("button", { name: "Deny" }));
    expect(await panel.findByText("Denied", {}, { timeout: 10_000 })).toBeTruthy();

    fireEvent.click(panel.getByRole("button", { name: "Action card" }));
    expect(await panel.findByRole("button", { name: "Apply" })).toBeTruthy();
    expect(panel.getByRole("button", { name: "Deny" })).toBeTruthy();
    expect(panel.getByText("Waiting for your decision")).toBeTruthy();
  }, 15_000);

  it("keeps the default thread's draft out of the labelled thread", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Half a draft" } });

    fireEvent.click(screen.getByRole("button", { name: "Labelled thread" }));

    expect((screen.getByLabelText("Ask the agent") as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Default thread" }));
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Half a draft");
  });
});

describe("Message queue", () => {
  it("queues two messages while a reply streams, and sends them as one message after it", async () => {
    render(<App labelledChatFetch={scriptedFetch(0, PROPOSE_SCRIPT)} />);
    fireEvent.click(screen.getByRole("button", { name: "Labelled thread" }));
    const panel = within(screen.getByTestId("labelled-panel"));
    fireEvent.click(panel.getByLabelText("Queue while replying"));

    fireEvent.change(panel.getByLabelText("Ask the agent"), { target: { value: "Tidy the note" } });
    fireEvent.click(panel.getByRole("button", { name: "Send" }));
    await panel.findByRole("button", { name: "Stop" });

    const input = panel.getByLabelText("Ask the agent");
    fireEvent.change(input, { target: { value: "Also check the table of contents." } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    fireEvent.change(input, { target: { value: "And keep the intro under 100 words." } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(panel.getByRole("group", { name: "Queued messages" }).textContent).toContain(
      "And keep the intro under 100 words.",
    );

    const joined = "Also check the table of contents.\nAnd keep the intro under 100 words.";
    await waitFor(
      () => {
        const leaves = Array.from(document.querySelectorAll('[data-testid="labelled-panel"] *'))
          .filter((el) => el.childElementCount === 0)
          .map((el) => el.textContent);
        expect(leaves).toContain(joined);
      },
      { timeout: 15000 },
    );
    expect(panel.queryByRole("group", { name: "Queued messages" })).toBeNull();
  }, 30000);
});
