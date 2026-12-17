// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DRAFT_STORAGE_PREFIX,
  defaultDraftKey,
  pruneDrafts,
  readDraft,
  writeDraft,
} from "./draft-store";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 6);

function stored(key: string): unknown {
  const raw = window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${key}`);
  return raw === null ? null : JSON.parse(raw);
}

describe("draft store", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stores the text as JSON with savedAt under the prefixed key and reads it back", () => {
    writeDraft("k", "hi", NOW);
    expect(DRAFT_STORAGE_PREFIX).toBe("shared-chat.draft.");
    expect(stored("k")).toEqual({ text: "hi", savedAt: NOW });
    expect(readDraft("k")).toBe("hi");
  });

  it("removes the key when the text is empty or whitespace only", () => {
    writeDraft("k", "hi");
    writeDraft("k", "");
    expect(window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}k`)).toBeNull();
    writeDraft("k", "hi");
    writeDraft("k", "  \n");
    expect(window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}k`)).toBeNull();
  });

  it("reads an empty string for bad JSON", () => {
    window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}k`, "{not json");
    expect(readDraft("k")).toBe("");
  });

  it("reads an empty string for a value without a string text", () => {
    window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}k`, JSON.stringify({ text: 3, savedAt: NOW }));
    expect(readDraft("k")).toBe("");
    window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}k`, JSON.stringify({ savedAt: NOW }));
    expect(readDraft("k")).toBe("");
  });

  it("reads an empty string for a missing key", () => {
    expect(readDraft("missing")).toBe("");
  });

  it("prunes entries older than 30 days and keeps the recent ones", () => {
    writeDraft("old", "a", NOW - 31 * DAY_MS);
    writeDraft("new", "b", NOW - DAY_MS);
    pruneDrafts(NOW);
    expect(window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}old`)).toBeNull();
    expect(readDraft("new")).toBe("b");
  });

  it("prunes a prefixed entry with bad JSON and leaves unprefixed keys alone", () => {
    window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}broken`, "{");
    window.localStorage.setItem("other.key", "keep");
    pruneDrafts(NOW);
    expect(window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}broken`)).toBeNull();
    expect(window.localStorage.getItem("other.key")).toBe("keep");
  });

  it("reads, writes and prunes without throwing when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "key").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readDraft("k")).toBe("");
    expect(() => writeDraft("k", "hi")).not.toThrow();
    expect(() => writeDraft("k", "")).not.toThrow();
    expect(() => pruneDrafts(NOW)).not.toThrow();
  });

  it("joins pathname and search into the default key", () => {
    expect(defaultDraftKey({ pathname: "/ideas/1", search: "?tab=chat" })).toBe("/ideas/1?tab=chat");
    expect(defaultDraftKey({ pathname: "/", search: "" })).toBe("/");
  });
});
