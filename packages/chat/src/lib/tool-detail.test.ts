import { describe, expect, it } from "vitest";

import { formatToolDuration, toolDetail } from "./tool-detail.ts";

describe("toolDetail", () => {
  it("reads a command from args.inputText, folding whitespace in the preview", () => {
    expect(toolDetail({ inputText: "pnpm -C frontend run lint" }, undefined)).toEqual({
      input: "pnpm -C frontend run lint",
      inputKind: "command",
      preview: "pnpm -C frontend run lint",
      path: null,
      range: null,
      output: null,
    });
    const multi = toolDetail({ inputText: "git add .\n  git commit\n" }, undefined);
    expect(multi?.preview).toBe("git add . git commit");
    expect(multi?.input).toBe("git add .\n  git commit\n");
    expect(toolDetail({ inputText: "make all", path: "src/a.md" }, undefined)?.input).toBe("make all");
  });

  it("reads a JSON object as args, pretty-printed, with the preview chosen by key order", () => {
    const pathFirst = toolDetail({ inputText: '{"path":"src/a.py","start_line":2}' }, undefined);
    expect(pathFirst?.inputKind).toBe("args");
    expect(pathFirst?.input).toBe('{\n  "path": "src/a.py",\n  "start_line": 2\n}');
    expect(pathFirst?.preview).toBe("a.py");
    expect(pathFirst?.range).toBeNull();
    expect(toolDetail({ input: { pattern: "foo", path: "src" } }, undefined)?.preview).toBe("src");
    expect(toolDetail({ inputText: '{"n":1}', path: "x.md" }, undefined)?.preview).toBe("x.md");
    expect(toolDetail({ inputText: '{"n":1}' }, undefined)?.preview).toBe('{"n":1}');
    expect(toolDetail({ path: "src/a.md", input: { content: "x" } }, "out")).toEqual({
      input: '{\n  "content": "x"\n}',
      inputKind: "args",
      preview: "a.md",
      path: "src/a.md",
      range: null,
      output: "out",
    });
    const textInput = toolDetail({ inputText: '{"content":"x"}', path: "src/a.md" }, undefined);
    expect(textInput?.input).toBe('{\n  "content": "x"\n}');
    expect(textInput?.path).toBe("src/a.md");
    const ownPath = toolDetail({ path: "src/a.md", input: { path: null, content: "x" } }, "out");
    expect(ownPath?.input).toBe('{\n  "path": null,\n  "content": "x"\n}');
    expect(ownPath?.path).toBe("src/a.md");
  });

  it("keeps a cut JSON string as a command with its raw text and no output", () => {
    const cut = toolDetail({ inputText: '{"a":"b…' }, "done");
    expect(cut).toEqual({
      input: '{"a":"b…',
      inputKind: "command",
      preview: '{"a":"b…',
      path: null,
      range: null,
      output: null,
    });
  });

  it("shows a non-placeholder string result as output, and no output otherwise", () => {
    expect(toolDetail({ inputText: "make" }, "lint failed")?.output).toBe("lint failed");
    for (const result of ["done", "", undefined, { ok: "yes" }]) {
      expect(toolDetail({ inputText: "make" }, result)?.output).toBeNull();
    }
  });

  it("returns null when the part has no input and no output", () => {
    expect(toolDetail({}, "done")).toBeNull();
    expect(toolDetail({ path: "a.md" }, "done")).toBeNull();
    expect(toolDetail({ path: "src/a.md" }, "done")).toBeNull();
    expect(toolDetail({ input: {} }, "done")).toBeNull();
    expect(toolDetail({ inputText: "" }, undefined)).toBeNull();
  });

  it("returns a detail with the path as preview when there is output but no input", () => {
    expect(toolDetail({ path: "a.md" }, "out")).toEqual({
      input: null,
      inputKind: null,
      preview: "a.md",
      path: null,
      range: null,
      output: "out",
    });
    expect(toolDetail({ path: "src/a.md" }, "out")).toEqual({
      input: null,
      inputKind: null,
      preview: "a.md",
      path: "src/a.md",
      range: null,
      output: "out",
    });
  });

  it("previews an agy command and folds its whitespace", () => {
    const detail = toolDetail({ inputText: '{"CommandLine":"swift  test\\n --filter X"}' }, undefined);
    expect(detail?.inputKind).toBe("args");
    expect(detail?.preview).toBe("swift test --filter X");
    expect(detail?.range).toBeNull();
  });

  it("previews an agy file path as its basename and reads its line range", () => {
    const file = toolDetail(
      { input: { AbsolutePath: "/r/App/Coding/ModelEffortSheet.swift", StartLine: 1, EndLine: 172 } },
      undefined,
    );
    expect(file?.preview).toBe("ModelEffortSheet.swift");
    expect(file?.range).toBe("L1–172");
    expect(
      toolDetail({ input: { AbsolutePath: "/r/App/Coding/ModelEffortSheet.swift", StartLine: 5 } }, undefined)
        ?.range,
    ).toBe("L5");
    expect(
      toolDetail({ input: { AbsolutePath: "/r/App/Coding/ModelEffortSheet.swift", EndLine: 9 } }, undefined)
        ?.range,
    ).toBeNull();
    expect(
      toolDetail({ input: { AbsolutePath: "/r/App/Coding/ModelEffortSheet.swift", StartLine: 1.5, EndLine: 172 } }, undefined)
        ?.range,
    ).toBeNull();
    expect(
      toolDetail({ input: { AbsolutePath: "/r/App/Coding/ModelEffortSheet.swift", StartLine: 1, EndLine: 172.5 } }, undefined)
        ?.range,
    ).toBeNull();
  });

  it("previews a Codex target file, Windows path and trailing-separator path as basenames", () => {
    expect(toolDetail({ input: { TargetFile: "C:\\src\\b.ts" } }, undefined)?.preview).toBe("b.ts");
    expect(toolDetail({ input: { Path: "src/dir/" } }, undefined)?.preview).toBe("dir");
  });
});

describe("formatToolDuration", () => {
  it("formats milliseconds, tenths of seconds and minutes", () => {
    expect(formatToolDuration(0)).toBe("0ms");
    expect(formatToolDuration(850)).toBe("850ms");
    expect(formatToolDuration(1800)).toBe("1.8s");
    expect(formatToolDuration(59_940)).toBe("59.9s");
    expect(formatToolDuration(125_000)).toBe("2m 05s");
  });
});
