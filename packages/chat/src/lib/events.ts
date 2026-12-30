/**
 * The wire protocol between `/api/chat` and the browser: one JSON object per line
 * (NDJSON). The server turns Claude Code's stream-json into these events.
 */

/** Why a run ended without a normal result. */
export type ChatErrorCode = "timeout" | "aborted" | "session_not_found" | "exit" | "interrupted";

/** What the user decided for an action. */
export type ActionDecision = "apply" | "deny";

/**
 * Who started a compaction: `auto` near the context limit, `manual` by the user, `idle` by the
 * backend while the chat was idle, before its prompt cache expired.
 */
export type CompactTrigger = "auto" | "manual" | "idle";

/** The name of the data part that holds a compaction in a message's parts. */
export const COMPACT_PART_NAME = "compact";

export type ChatEvent =
  /** The run started. `model` is the full model id the CLI reports. The first event after any `queued` events. */
  | { readonly type: "meta"; readonly model: string }
  /** A text delta from the reply. */
  | { readonly type: "text"; readonly text: string }
  /**
   * The agent started a tool call. `id` is the call's id, which the matching
   * `tool_result` names. `path` is relative to the docs root, when it is inside it.
   * `input` is the call's input object, when the producer sends it. A producer sends it
   * only for a tool that feeds a panel, since a write call can carry a whole file. `card` is an
   * app-defined summary card for the call, an object of string values, when the producer sends it.
   * `inputText` is a short, already-redacted preview of the call's input, when the producer sends it.
   */
  | {
      readonly type: "tool";
      readonly id: string;
      readonly name: string;
      readonly path?: string;
      readonly input?: Readonly<Record<string, unknown>>;
      readonly inputText?: string;
      readonly card?: Readonly<Record<string, string>>;
    }
  /**
   * A tool call finished. `isError` is true when the tool reported a failure.
   * `inputText` and `resultText` are short, already-redacted previews of the call's input and
   * the result; `resultChars` is the full result length in characters. Each is optional.
   */
  | {
      readonly type: "tool_result";
      readonly id: string;
      readonly isError: boolean;
      readonly inputText?: string;
      readonly resultText?: string;
      readonly resultChars?: number;
    }
  /** The run finished with a result. Always the last event of a successful run. */
  | {
      readonly type: "done";
      readonly sessionId: string;
      readonly result: string;
      readonly isError: boolean;
      /** The commit the run produced, when the backend reports one. */
      readonly commitSha?: string;
    }
  /** The run failed. Always the last event of a failed run. */
  | { readonly type: "error"; readonly message: string; readonly code?: ChatErrorCode }
  /**
   * The run waits for a free slot. `position` is 1 for the next run to start. Sent before `meta`,
   * and again when the position changes. The run's events follow once it starts.
   */
  | { readonly type: "queued"; readonly position: number }
  /**
   * The agent proposes an action that waits for the user's apply or deny. `id` is the action id
   * the matching `action_result` names, and the id the contract's action route takes.
   */
  | {
      readonly type: "action";
      readonly id: string;
      readonly name: string;
      readonly summary: string;
    }
  /** The user decided the action. */
  | { readonly type: "action_result"; readonly id: string; readonly decision: ActionDecision }
  /**
   * The session was compacted: the agent now continues from a summary of the earlier turns.
   * `trigger` is `auto` when the CLI compacted near the context limit, `manual` when the user asked,
   * `idle` when the backend compacted the idle chat before its prompt cache expired.
   * Sent in the run's place among its events. Contract 1.5.0.
   */
  | { readonly type: "compact"; readonly trigger: CompactTrigger };
