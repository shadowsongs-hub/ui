/**
 * Message metadata the chat shows: the kind of a context row, and the time under a message.
 * The times are in the browser's time zone.
 */

import type { ThreadMessageLike } from "@assistant-ui/react";

/** The metadata kind of a row the thread shows as collapsed context, not as a bubble. */
export const CONTEXT_KIND = "context";

type ContentPart = Exclude<ThreadMessageLike["content"], string>[number];

function isContextMessage(message: ThreadMessageLike): boolean {
  return message.metadata?.custom?.kind === CONTEXT_KIND;
}

function contentParts(message: ThreadMessageLike): ContentPart[] {
  const { content } = message;
  return typeof content === "string" ? [{ type: "text", text: content }] : [...content];
}

/**
 * Merges each run of adjacent context messages into one message. The merged message takes the
 * first message's fields (id, role, metadata with its time) and has the content parts of every row
 * in the run, in order (a row's string content counts as one text part). A message that is not context ends a run and passes through unchanged, as does a run of
 * one. The app marks its context rows with `metadata.custom.kind === CONTEXT_KIND`. Message ids
 * are the app's: assign them after merging when they depend on position. The input is not mutated.
 */
export function mergeContextMessages(messages: readonly ThreadMessageLike[]): ThreadMessageLike[] {
  const merged: ThreadMessageLike[] = [];
  for (const message of messages) {
    const last = merged.at(-1);
    if (last !== undefined && isContextMessage(message) && isContextMessage(last)) {
      merged[merged.length - 1] = {
        ...last,
        content: [...contentParts(last), ...contentParts(message)],
      };
    } else {
      merged.push(message);
    }
  }
  return merged;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function twoDigits(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function clockTime(time: Date): string {
  return `${twoDigits(time.getHours())}:${twoDigits(time.getMinutes())}`;
}

function dayAndMonth(time: Date): string {
  return `${time.getDate()} ${MONTHS[time.getMonth()]}`;
}

/**
 * The time shown under a chat message: the clock time alone on the same local day as `now`,
 * "28 Oct 14:05" in another day of this year, and "28 Oct 2025 14:05" in another year. The
 * months are English and the clock is 24-hour.
 */
export function formatMessageTime(time: Date, now: Date): string {
  if (time.getFullYear() !== now.getFullYear()) {
    return formatFullMessageTime(time);
  }
  const sameDay = time.getMonth() === now.getMonth() && time.getDate() === now.getDate();
  if (sameDay) return clockTime(time);
  return `${dayAndMonth(time)} ${clockTime(time)}`;
}

/** The full local date and time of a message, for its tooltip: "28 Oct 2025 14:05". */
export function formatFullMessageTime(time: Date): string {
  return `${dayAndMonth(time)} ${time.getFullYear()} ${clockTime(time)}`;
}
