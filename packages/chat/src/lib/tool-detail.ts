/**
 * What an expandable tool row shows: the input the call ran with and the output it returned. The
 * rules are the ones the console sends (`args.inputText`, `args.input`, a string `result`).
 */
export interface ToolDetail {
  /** The text under Command or Args, or null when the call had no input. */
  readonly input: string | null;
  /** `command` for a plain command string, `args` for a JSON object; null with no input. */
  readonly inputKind: "command" | "args" | null;
  /** The one-line summary of the row. Whitespace is folded, and CSS truncates it. */
  readonly preview: string;
  /** The output, or null. `"done"` is the placeholder for "no text", so it is not output. */
  readonly output: string | null;
}

/** The keys a JSON input shows in the row summary, in priority order. */
const PREVIEW_KEYS = ["command", "file_path", "path", "notebook_path", "pattern", "url", "query"] as const;

/** A plain JSON object with at least one key, or null. */
function objectWithKeys(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return Object.keys(value).length > 0 ? (value as Record<string, unknown>) : null;
}

/** The JSON object a string holds, or null when it does not parse to one. A cut string does not parse. */
function parseObject(text: string): Record<string, unknown> | null {
  try {
    return objectWithKeys(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The first non-empty string among the preview keys, else `args.path`, else the compact JSON. */
function argsPreview(input: Record<string, unknown>, args: Readonly<Record<string, unknown>>): string {
  for (const key of PREVIEW_KEYS) {
    const value = input[key];
    if (typeof value === "string" && value !== "") return value;
  }
  if (typeof args.path === "string" && args.path !== "") return args.path;
  return JSON.stringify(input);
}

/**
 * The detail of one tool part, or null when the row has nothing to expand. Input comes from
 * `args.inputText` (a command, or a JSON object as text) or else `args.input` (an object). Output
 * is a non-empty string result other than `"done"`.
 */
export function toolDetail(args: Readonly<Record<string, unknown>>, result: unknown): ToolDetail | null {
  const text = typeof args.inputText === "string" && args.inputText !== "" ? args.inputText : undefined;
  let input: string | null = null;
  let inputKind: ToolDetail["inputKind"] = null;
  let preview = typeof args.path === "string" ? args.path : "";
  if (text !== undefined) {
    const object = parseObject(text);
    if (object === null) {
      input = text;
      inputKind = "command";
      preview = text.replace(/\s+/g, " ").trim();
    } else {
      input = JSON.stringify(object, null, 2);
      inputKind = "args";
      preview = argsPreview(object, args);
    }
  } else {
    const object = objectWithKeys(args.input);
    if (object !== null) {
      input = JSON.stringify(object, null, 2);
      inputKind = "args";
      preview = argsPreview(object, args);
    }
  }
  const output = typeof result === "string" && result !== "" && result !== "done" ? result : null;
  if (input === null && output === null) return null;
  return { input, inputKind, preview, output };
}

/**
 * A duration as the row shows it: `850ms` below one second, `1.8s` below a minute (one decimal),
 * then `2m 05s`.
 */
export function formatToolDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}
