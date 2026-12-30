import { describe, expect, it } from "vitest";

import { formatToolGroupSummary, summarizeToolGroup, toolVerb, type ToolGroupCall } from "./tool-groups.ts";

/** A finished call whose JSON input object is `input`. */
function call(toolName: string, input: Record<string, unknown> = {}, result: unknown = "done"): ToolGroupCall {
  return { toolName, args: { input }, result };
}

/** A call that has not received its result yet. */
function runningCall(toolName: string, input: Record<string, unknown> = {}): ToolGroupCall {
  return { toolName, args: { input }, result: undefined };
}

describe("toolVerb", () => {
  it("maps Claude, Antigravity and Codex tool names into verb classes", () => {
    for (const name of ["Bash", "run_command", "command_execution"]) {
      expect(toolVerb(name), name).toBe("command");
    }
    for (const name of ["Write", "write_file", "edit_file", "file_change"]) {
      expect(toolVerb(name), name).toBe("edit");
    }
    for (const name of ["Grep", "Glob", "grep_search", "mcp_x_batch_search"]) {
      expect(toolVerb(name), name).toBe("search");
    }
    expect(toolVerb("WebFetch")).toBe("fetch");
    expect(toolVerb("TodoWrite")).toBe("other");
    expect(toolVerb("unknown_tool")).toBe("other");
  });
});

describe("summarizeToolGroup and formatToolGroupSummary", () => {
  it("TC1: summarises a finished run with verb counts in the header", () => {
    const calls = [
      call("read_file", { AbsolutePath: "/a/A.swift" }),
      call("Read", { file_path: "/a/B.swift" }),
      call("view_file", { Path: "/a/C.swift" }),
      call("mcp_repo_batch_search", { query: "x" }),
    ];
    const summary = summarizeToolGroup(calls);
    expect(summary).toEqual({
      steps: 4,
      running: 0,
      done: 4,
      failed: 0,
      verbs: { read: 3, edit: 0, search: 1, command: 0, fetch: 0, other: 0 },
    });
    expect(formatToolGroupSummary(summary)).toBe("4 steps · 3 reads, 1 search");
  });

  it("TC2: shows done, failed and running counts while a call runs", () => {
    const inFlight = [
      call("Read", { file_path: "/a/A.swift" }),
      call("Read", { file_path: "/a/B.swift" }),
      call("Grep", { pattern: "x" }),
      call("Bash", { command: "ls" }),
      runningCall("Edit", { file_path: "/a/A.swift" }),
    ];
    expect(formatToolGroupSummary(summarizeToolGroup(inFlight))).toBe("5 steps · 4 done, 1 running");

    const failed = inFlight.map((entry, index) =>
      index === 0 ? { ...entry, result: "boom", isError: true } : entry,
    );
    expect(formatToolGroupSummary(summarizeToolGroup(failed))).toBe("5 steps · 3 done, 1 failed, 1 running");
    expect(formatToolGroupSummary(summarizeToolGroup([runningCall("Bash", { command: "x" })]))).toBe(
      "1 step · 1 running",
    );
  });

  it("TC3: counts repeated reads or edits of one known path once", () => {
    const reads = [
      call("read_file", { AbsolutePath: "/a/A.swift" }),
      { toolName: "read_file", args: { inputText: '{"AbsolutePath":"/a/A.swift"}' }, result: "done" },
      call("Read", { file_path: "/a/B.swift" }),
    ];
    expect(formatToolGroupSummary(summarizeToolGroup(reads))).toBe("3 steps · 2 reads");

    const edits = [
      call("Edit", { file_path: "/a/A.swift" }),
      call("Edit", { file_path: "/a/A.swift" }),
      call("file_change", {}),
    ];
    expect(formatToolGroupSummary(summarizeToolGroup(edits))).toBe("3 steps · 2 edits");

    const commands = [call("Bash", { command: "ls" }), call("Bash", { command: "ls" })];
    expect(formatToolGroupSummary(summarizeToolGroup(commands))).toBe("2 steps · 2 commands");
  });

  it("TC5: keeps the fixed verb order and singulars", () => {
    const done = [
      call("WebFetch", { url: "https://example.com" }),
      call("Bash", { command: "ls" }),
      call("Edit", { file_path: "/a/A.swift" }),
      call("Read", { file_path: "/a/B.swift" }),
      call("Grep", { pattern: "x" }),
    ];
    expect(formatToolGroupSummary(summarizeToolGroup(done))).toBe(
      "5 steps · 1 read, 1 edit, 1 search, 1 command, 1 fetch",
    );
    expect(formatToolGroupSummary(summarizeToolGroup([call("TodoWrite", {})]))).toBe("1 step · 1 other");
  });

  it("TC6: counts a failed finished call in failed and leaves the header in the verb form", () => {
    const calls = [
      call("Read", { file_path: "/a/A.swift" }),
      { ...call("Read", { file_path: "/a/B.swift" }, "boom"), isError: true },
    ];
    const summary = summarizeToolGroup(calls);
    expect(summary.done).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.running).toBe(0);
    expect(formatToolGroupSummary(summary)).toBe("2 steps · 2 reads");
  });
});
