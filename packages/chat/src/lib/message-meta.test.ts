import type { ThreadMessageLike } from "@assistant-ui/react";
import { describe, expect, it } from "vitest";

import {
  CONTEXT_KIND,
  formatFullMessageTime,
  formatMessageTime,
  mergeContextMessages,
} from "./message-meta";

// Dates use the local constructor, so the expected text does not depend on the time zone.
describe("formatMessageTime", () => {
  const now = new Date(2026, 10, 2, 16, 30);

  it("shows the clock time alone on the same local day, 24-hour and two-digit", () => {
    expect(formatMessageTime(new Date(2026, 10, 2, 14, 5), now)).toBe("14:05");
    expect(formatMessageTime(new Date(2026, 10, 2, 0, 0), now)).toBe("00:00");
  });

  it("adds the day and month in another day of this year", () => {
    expect(formatMessageTime(new Date(2026, 9, 28, 14, 5), now)).toBe("28 Oct 14:05");
  });

  it("adds the year in another year", () => {
    expect(formatMessageTime(new Date(2025, 9, 28, 14, 5), now)).toBe("28 Oct 2025 14:05");
  });

  it("adds the year for the same month and day of an earlier year", () => {
    expect(formatMessageTime(new Date(2025, 10, 2, 14, 5), now)).toBe("2 Nov 2025 14:05");
  });
});

describe("formatFullMessageTime", () => {
  it("gives the full local date and time for the tooltip", () => {
    expect(formatFullMessageTime(new Date(2026, 9, 28, 14, 5))).toBe("28 Oct 2026 14:05");
  });
});

describe("CONTEXT_KIND", () => {
  it("is the metadata kind of a context row", () => {
    expect(CONTEXT_KIND).toBe("context");
  });
});

describe("mergeContextMessages", () => {
  const time = "2026-11-02T10:00:00.000Z";

  function context(id: string, text: string, at = time): ThreadMessageLike {
    return {
      id,
      role: "user",
      content: [{ type: "text", text }],
      metadata: { custom: { kind: CONTEXT_KIND, time: at } },
    };
  }

  function bubble(id: string, text: string): ThreadMessageLike {
    return { id, role: "user", content: [{ type: "text", text }], metadata: { custom: { time } } };
  }

  function reply(id: string): ThreadMessageLike {
    return { id, role: "assistant", content: [{ type: "text", text: "Done." }] };
  }

  it("returns an empty list for no messages", () => {
    expect(mergeContextMessages([])).toEqual([]);
  });

  it("keeps messages with no context rows as the same objects", () => {
    const messages = [bubble("a", "Hi"), reply("b")];
    const result = mergeContextMessages(messages);
    expect(result).toHaveLength(2);
    expect(result[0]).toBe(messages[0]);
    expect(result[1]).toBe(messages[1]);
  });

  it("merges two adjacent context rows into one with a text part per row", () => {
    const result = mergeContextMessages([
      context("c1", "First note", "2026-11-02T10:00:00.000Z"),
      context("c2", "Second note", "2026-11-02T11:00:00.000Z"),
    ]);
    expect(result).toEqual([
      {
        id: "c1",
        role: "user",
        content: [
          { type: "text", text: "First note" },
          { type: "text", text: "Second note" },
        ],
        metadata: { custom: { kind: CONTEXT_KIND, time: "2026-11-02T10:00:00.000Z" } },
      },
    ]);
  });

  it("merges three adjacent context rows, keeping the first row's id and time", () => {
    const result = mergeContextMessages([
      context("c1", "A", "2026-11-02T10:00:00.000Z"),
      context("c2", "B", "2026-11-02T11:00:00.000Z"),
      context("c3", "C", "2026-11-02T12:00:00.000Z"),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("c1");
    expect(result[0]?.metadata?.custom).toEqual({
      kind: CONTEXT_KIND,
      time: "2026-11-02T10:00:00.000Z",
    });
    expect(result[0]?.content).toEqual([
      { type: "text", text: "A" },
      { type: "text", text: "B" },
      { type: "text", text: "C" },
    ]);
  });

  it("ends a run at a user bubble: context, bubble, context gives three messages", () => {
    const result = mergeContextMessages([context("c1", "A"), bubble("b1", "Hi"), context("c2", "B")]);
    expect(result.map((message) => message.id)).toEqual(["c1", "b1", "c2"]);
  });

  it("ends a run at an assistant message", () => {
    const result = mergeContextMessages([context("c1", "A"), reply("r1"), context("c2", "B")]);
    expect(result.map((message) => message.id)).toEqual(["c1", "r1", "c2"]);
  });

  it("treats a string content as one text part", () => {
    const result = mergeContextMessages([
      { id: "c1", role: "user", content: "Plain", metadata: { custom: { kind: CONTEXT_KIND } } },
      context("c2", "Styled"),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]?.content).toEqual([
      { type: "text", text: "Plain" },
      { type: "text", text: "Styled" },
    ]);
  });

  it("keeps every part of a context row that already has two text parts", () => {
    const first: ThreadMessageLike = {
      id: "c1",
      role: "user",
      content: [
        { type: "text", text: "A" },
        { type: "text", text: "B" },
      ],
      metadata: { custom: { kind: CONTEXT_KIND, time } },
    };
    const result = mergeContextMessages([first, context("c2", "C")]);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("c1");
    expect(result[0]?.metadata?.custom).toEqual({ kind: CONTEXT_KIND, time });
    expect(result[0]?.content).toEqual([
      { type: "text", text: "A" },
      { type: "text", text: "B" },
      { type: "text", text: "C" },
    ]);
  });

  it("does not mutate the input array or its messages", () => {
    const first = context("c1", "A");
    const second = context("c2", "B");
    const messages = [first, second];
    const snapshot = structuredClone(messages);

    mergeContextMessages(messages);

    expect(messages).toHaveLength(2);
    expect(messages[0]).toBe(first);
    expect(messages).toEqual(snapshot);
  });

  it("gives the mixed sequence: context, context, bubble, assistant, context", () => {
    const result = mergeContextMessages([
      context("c1", "A"),
      context("c2", "B"),
      bubble("b1", "Hi"),
      reply("r1"),
      context("c3", "C"),
    ]);
    expect(result.map((message) => message.id)).toEqual(["c1", "b1", "r1", "c3"]);
    expect(result[0]?.content).toEqual([
      { type: "text", text: "A" },
      { type: "text", text: "B" },
    ]);
    expect(result[3]?.content).toEqual([{ type: "text", text: "C" }]);
  });
});
