/**
 * Unsent composer text, kept per chat in localStorage. No React here, so the storage rules are
 * tested on their own. Every storage call is wrapped: blocked storage reads as no draft and
 * writes nothing, as ThemeProvider does.
 */

/** The localStorage key prefix. The chat key follows it. */
export const DRAFT_STORAGE_PREFIX = "shared-chat.draft.";

/** Drafts older than this are removed on mount. */
const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface StoredDraft {
  readonly text: string;
  readonly savedAt: number;
}

/** The default chat key: the page path and its query. */
export function defaultDraftKey(location: Pick<Location, "pathname" | "search">): string {
  return `${location.pathname}${location.search}`;
}

/** The parsed draft of a stored value, or null when it is not a draft. */
function parseDraft(raw: string): StoredDraft | null {
  try {
    const value = JSON.parse(raw) as Partial<StoredDraft> | null;
    if (typeof value?.text !== "string") return null;
    return { text: value.text, savedAt: typeof value.savedAt === "number" ? value.savedAt : NaN };
  } catch {
    return null;
  }
}

/** The draft text for a chat key, or "" when there is none or storage cannot be read. */
export function readDraft(key: string): string {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_PREFIX + key);
    if (raw === null) return "";
    return parseDraft(raw)?.text ?? "";
  } catch {
    return "";
  }
}

/** Stores the draft for a chat key. Empty or whitespace-only text removes the key. */
export function writeDraft(key: string, text: string, now: number = Date.now()): void {
  try {
    if (text.trim() === "") {
      window.localStorage.removeItem(DRAFT_STORAGE_PREFIX + key);
      return;
    }
    const stored: StoredDraft = { text, savedAt: now };
    window.localStorage.setItem(DRAFT_STORAGE_PREFIX + key, JSON.stringify(stored));
  } catch {
    // Blocked or full storage: the draft is not kept.
  }
}

/**
 * Removes the drafts older than 30 days, and the prefixed entries that are not valid drafts. An
 * entry without a numeric `savedAt` has no age, so it goes too.
 */
export function pruneDrafts(now: number = Date.now()): void {
  try {
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(DRAFT_STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const raw = storage.getItem(key);
      const draft = raw === null ? null : parseDraft(raw);
      if (draft === null || !(now - draft.savedAt <= DRAFT_MAX_AGE_MS)) storage.removeItem(key);
    }
  } catch {
    // Blocked storage: nothing to prune.
  }
}
