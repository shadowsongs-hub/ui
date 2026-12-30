import { toolInputObject } from "./tool-detail.ts";

/** The verb classes a tool name maps to in a group header. */
export type ToolVerb = "read" | "edit" | "search" | "command" | "fetch" | "other";

/** One tool call of a group, as the summary reads it. */
export interface ToolGroupCall {
  readonly toolName: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly result: unknown;
  readonly isError?: boolean;
}

/** The count of each verb class in a group. */
export interface ToolGroupVerbs {
  readonly read: number;
  readonly edit: number;
  readonly search: number;
  readonly command: number;
  readonly fetch: number;
  readonly other: number;
}

/** The counts the group header is built from. */
export interface ToolGroupSummary {
  readonly steps: number;
  readonly running: number;
  readonly done: number;
  readonly failed: number;
  readonly verbs: ToolGroupVerbs;
}

const READ_NAMES: ReadonlySet<string> = new Set([
  "read",
  "notebookread",
  "read_file",
  "view_file",
  "view_file_outline",
  "view_code_item",
]);

const EDIT_NAMES: ReadonlySet<string> = new Set([
  "edit",
  "multiedit",
  "write",
  "notebookedit",
  "edit_file",
  "write_file",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "file_change",
]);

const SEARCH_NAMES: ReadonlySet<string> = new Set([
  "grep",
  "glob",
  "ls",
  "websearch",
  "grep_search",
  "find_by_name",
  "codebase_search",
  "list_dir",
  "search_web",
]);

const COMMAND_NAMES: ReadonlySet<string> = new Set([
  "bash",
  "bashoutput",
  "run_command",
  "command_execution",
  "shell",
  "exec_command",
  "local_shell_call",
]);

const FETCH_NAMES: ReadonlySet<string> = new Set(["webfetch", "read_url_content"]);

/** The order of the verb counts in the header. */
const VERB_ORDER = ["read", "edit", "search", "command", "fetch", "other"] as const;

/** The singular and plural word of each verb count. */
const VERB_WORDS: Record<ToolVerb, readonly [string, string]> = {
  read: ["read", "reads"],
  edit: ["edit", "edits"],
  search: ["search", "searches"],
  command: ["command", "commands"],
  fetch: ["fetch", "fetches"],
  other: ["other", "others"],
};

/** The keys that name a file path, in the known-path order. */
const PATH_KEYS = ["file_path", "path", "notebook_path", "AbsolutePath", "TargetFile", "Path"] as const;

/** The verb class of one tool name, case-insensitively. */
export function toolVerb(name: string): ToolVerb {
  const lower = name.toLowerCase();
  if (READ_NAMES.has(lower)) return "read";
  if (EDIT_NAMES.has(lower)) return "edit";
  if (SEARCH_NAMES.has(lower) || /^mcp_.*search$/.test(lower)) return "search";
  if (COMMAND_NAMES.has(lower)) return "command";
  if (FETCH_NAMES.has(lower)) return "fetch";
  return "other";
}

/** The known file path of one call: the first non-empty string among the path keys, else `args.path`. */
function knownPath(call: ToolGroupCall): string | null {
  const input = toolInputObject(call.args);
  if (input !== null) {
    for (const key of PATH_KEYS) {
      const value = input[key];
      if (typeof value === "string" && value !== "") return value;
    }
  }
  return typeof call.args.path === "string" && call.args.path !== "" ? call.args.path : null;
}

/** Counts the calls of a group: status per call, and verbs with repeated read/edit paths counted once. */
export function summarizeToolGroup(calls: readonly ToolGroupCall[]): ToolGroupSummary {
  let running = 0;
  let done = 0;
  let failed = 0;
  const verbs: Record<ToolVerb, number> = {
    read: 0,
    edit: 0,
    search: 0,
    command: 0,
    fetch: 0,
    other: 0,
  };
  const seenReadPaths = new Set<string>();
  const seenEditPaths = new Set<string>();
  for (const call of calls) {
    if (call.result === undefined) running += 1;
    else if (call.isError === true) failed += 1;
    else done += 1;
    const verb = toolVerb(call.toolName);
    if (verb === "read" || verb === "edit") {
      const path = knownPath(call);
      const seen = verb === "read" ? seenReadPaths : seenEditPaths;
      if (path !== null) {
        if (seen.has(path)) continue;
        seen.add(path);
      }
    }
    verbs[verb] += 1;
  }
  return { steps: calls.length, running, done, failed, verbs };
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The count-first header text: running counts while a call runs, else the verb counts. */
export function formatToolGroupSummary(summary: ToolGroupSummary): string {
  const steps = plural(summary.steps, "step", "steps");
  if (summary.running > 0) {
    const parts: string[] = [];
    if (summary.done > 0) parts.push(`${summary.done} done`);
    if (summary.failed > 0) parts.push(`${summary.failed} failed`);
    parts.push(`${summary.running} running`);
    return `${steps} · ${parts.join(", ")}`;
  }
  const verbParts = VERB_ORDER.flatMap((verb) => {
    const count = summary.verbs[verb];
    if (count === 0) return [];
    const [one, many] = VERB_WORDS[verb];
    return [plural(count, one, many)];
  });
  return `${steps} · ${verbParts.join(", ")}`;
}
