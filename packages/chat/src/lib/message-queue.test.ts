// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { joinQueued, mergeIntoComposer, useMemoryMessageQueue } from "./message-queue";

describe("joinQueued", () => {
  it("joins two texts with a line break", () => {
    expect(joinQueued(["a", "b"])).toBe("a\nb");
  });

  it("returns one text unchanged", () => {
    expect(joinQueued(["a"])).toBe("a");
  });
});

describe("mergeIntoComposer", () => {
  it("puts the queued texts before the current text", () => {
    expect(mergeIntoComposer(["a", "b"], "c")).toBe("a\nb\nc");
  });

  it("drops an empty current text", () => {
    expect(mergeIntoComposer(["a"], "")).toBe("a");
  });

  it("returns the current text when there are no queued texts", () => {
    expect(mergeIntoComposer([], "c")).toBe("c");
  });
});

describe("useMemoryMessageQueue", () => {
  it("adds two messages oldest first, with distinct ids", () => {
    const { result } = renderHook(() => useMemoryMessageQueue());
    act(() => result.current.onAdd("first"));
    act(() => result.current.onAdd("second"));
    const [one, two] = result.current.items;
    expect(result.current.items.map((item) => item.text)).toEqual(["first", "second"]);
    expect(one?.id).not.toBe(two?.id);
  });

  it("removes an item on edit and on remove, and keeps the others in order", () => {
    const { result } = renderHook(() => useMemoryMessageQueue());
    act(() => result.current.onAdd("a"));
    act(() => result.current.onAdd("b"));
    act(() => result.current.onAdd("c"));
    const [a, b] = result.current.items;
    act(() => result.current.onEdit(a!.id));
    expect(result.current.items.map((item) => item.text)).toEqual(["b", "c"]);
    act(() => result.current.onRemove(b!.id));
    expect(result.current.items.map((item) => item.text)).toEqual(["c"]);
  });

  it("empties the queue on flush", () => {
    const { result } = renderHook(() => useMemoryMessageQueue());
    act(() => result.current.onAdd("a"));
    act(() => result.current.onFlush());
    expect(result.current.items).toEqual([]);
  });
});
