/**
 * The shape the app's server returns for a stored chat session, before the thread
 * imports it. The app fetches and reads it; the chat item only maps it.
 */

import type { CompactTrigger } from "./events.ts";

/** One part of a stored assistant message. Stored tools are always finished. */
export type TranscriptPart =
  /** A text part of the reply. */
  | { type: "text"; text: string }
  /**
   * A compaction of the session, shown as a marker at this place. `trigger` is who
   * started it. `createdAt` is its ISO 8601 UTC time, or null or absent when the server sent none.
   */
  | { type: "compact"; trigger: CompactTrigger; createdAt?: string | null }
  /**
   * A tool call. `path` is set when the call touched a path. `isError` is true when it failed.
   * `input` is the call's input object, when stored. Store it only for a tool that feeds
   * a panel. `card` is an app-defined summary card for the call, an object of string values, when
   * stored.
   */
  | {
      type: "tool";
      id: string;
      name: string;
      path?: string;
      isError: boolean;
      input?: Record<string, unknown>;
      card?: Record<string, string>;
    };

/**
 * One stored image of a user message. `url` is where the app serves the image. The package only
 * renders it. `contentType` is optional.
 */
export interface TranscriptAttachment {
  readonly url: string;
  readonly name: string;
  readonly contentType?: string;
}

/**
 * One stored message: a user message as text, or an assistant message as parts. `createdAt` is
 * the message's ISO 8601 UTC time, or null when the server sent none. Absent, the thread message
 * gets no time metadata, so with `showMessageTime` it shows the time it was imported. Send
 * `createdAt` (or null) to show the stored time (or none). A user message's `attachments` are
 * its stored images. Absent or empty, the thread message has no attachments.
 */
export type TranscriptMessage =
  | {
      role: "user";
      text: string;
      createdAt?: string | null;
      attachments?: TranscriptAttachment[];
    }
  | { role: "assistant"; parts: TranscriptPart[]; createdAt?: string | null };
