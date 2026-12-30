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
  /**
   * The full `args.path` when the preview is the basename of a separate `args.path` that differs
   * from it, or null. Never folded into `input`, which stays what the tool received.
   */
  readonly path: string | null;
  /** The line range of a file read: `L<start>–<end>`, `L<start>`, or null. */
  readonly range: string | null;
  /** The output, or null. `"done"` is the placeholder for "no text", so it is not output. */
  readonly output: string | null;
}

/** The keys a JSON input shows in the row summary, in priority order. */
const PREVIEW_KEYS = [
  "command",
  "CommandLine",
  "file_path",
  "AbsolutePath",
  "TargetFile",
  "path",
  "Path",
  "notebook_path",
  "pattern",
  "url",
  "query",
] as const;

/** The preview keys whose value is a file path, shown as its basename. */
const PATH_PREVIEW_KEYS: ReadonlySet<string> = new Set([
  "file_path",
  "AbsolutePath",
  "TargetFile",
  "path",
  "Path",
  "notebook_path",
]);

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

/**
 * The JSON object of a tool call's input: `args.inputText` parsed as JSON, else `args.input` as an
 * object, or null. Shared with `tool-groups.ts` so the known-path read uses the same parser.
 */
export function toolInputObject(
  args: Readonly<Record<string, unknown>>,
): Record<string, unknown> | null {
  const text = typeof args.inputText === "string" && args.inputText !== "" ? args.inputText : undefined;
  if (text !== undefined) return parseObject(text);
  return objectWithKeys(args.input);
}

/** Whitespace folded to single spaces, as a command string reads. */
function foldWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The text after the last `/` or `\`, with trailing separators dropped. */
function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const slash = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return slash === -1 ? trimmed : trimmed.slice(slash + 1);
}

/** The preview and whether it comes from `args.path` rather than a key of the input object. */
function argsPreview(
  input: Record<string, unknown>,
  args: Readonly<Record<string, unknown>>,
): { readonly preview: string; readonly fromArgsPath: boolean } {
  for (const key of PREVIEW_KEYS) {
    const value = input[key];
    if (typeof value === "string" && value !== "") {
      if (key === "command" || key === "CommandLine") return { preview: foldWhitespace(value), fromArgsPath: false };
      if (PATH_PREVIEW_KEYS.has(key)) return { preview: basename(value), fromArgsPath: false };
      return { preview: value, fromArgsPath: false };
    }
  }
  if (typeof args.path === "string" && args.path !== "") {
    return { preview: basename(args.path), fromArgsPath: true };
  }
  return { preview: JSON.stringify(input), fromArgsPath: false };
}

/** The line range of the input, from integer `StartLine` and `EndLine`. */
function argsRange(input: Record<string, unknown> | null): string | null {
  if (input === null) return null;
  const start = Number.isInteger(input.StartLine) ? (input.StartLine as number) : null;
  if (start === null) return null;
  if (input.EndLine === undefined) return `L${start}`;
  if (!Number.isInteger(input.EndLine)) return null;
  return `L${start}–${(input.EndLine as number)}`;
}

/**
 * The detail of one tool part, or null when the row has nothing to expand. Input comes from
 * `args.inputText` (a command, or a JSON object as text) or else `args.input` (an object). Output
 * is a non-empty string result other than `"done"`.
 */
export function toolDetail(args: Readonly<Record<string, unknown>>, result: unknown): ToolDetail | null {
  const text = typeof args.inputText === "string" && args.inputText !== "" ? args.inputText : undefined;
  const argsPath = typeof args.path === "string" && args.path !== "" ? args.path : null;
  let input: string | null = null;
  let inputKind: ToolDetail["inputKind"] = null;
  let preview = argsPath !== null ? basename(argsPath) : "";
  let fromArgsPath = argsPath !== null;
  let inputObject: Record<string, unknown> | null = null;
  if (text !== undefined) {
    const object = parseObject(text);
    if (object === null) {
      input = text;
      inputKind = "command";
      preview = foldWhitespace(text);
      fromArgsPath = false;
    } else {
      input = JSON.stringify(object, null, 2);
      inputKind = "args";
      inputObject = object;
      const parsed = argsPreview(object, args);
      preview = parsed.preview;
      fromArgsPath = parsed.fromArgsPath;
    }
  } else {
    const object = objectWithKeys(args.input);
    if (object !== null) {
      input = JSON.stringify(object, null, 2);
      inputKind = "args";
      inputObject = object;
      const parsed = argsPreview(object, args);
      preview = parsed.preview;
      fromArgsPath = parsed.fromArgsPath;
    }
  }
  const output = typeof result === "string" && result !== "" && result !== "done" ? result : null;
  if (input === null && output === null) return null;
  const path =
    fromArgsPath && argsPath !== null && preview === basename(argsPath) && preview !== argsPath
      ? argsPath
      : null;
  const range = argsRange(inputObject);
  return { input, inputKind, preview, path, range, output };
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
