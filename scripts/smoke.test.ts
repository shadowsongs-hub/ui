import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findTarballs, parseSmokeArgs, peerSpecs, SMOKE_PACKAGES, USAGE } from "./smoke.ts";

describe("parseSmokeArgs", () => {
  it("accepts a tarball directory for vite and next", () => {
    expect(parseSmokeArgs(["next", "--from", ".registry-build"])).toEqual({
      ok: true,
      args: { fixture: "next", source: { kind: "dir", dir: ".registry-build" } },
    });
  });

  it("TC1: the registry with one version per UI package", () => {
    expect(
      parseSmokeArgs([
        "docker",
        "--from",
        "registry",
        "--chat-version",
        "0.18.0",
        "--theme-version",
        "0.1.0",
        "--feedback-version",
        "0.1.0",
      ]),
    ).toEqual({
      ok: true,
      args: {
        fixture: "docker",
        source: { kind: "registry", versions: { chat: "0.18.0", theme: "0.1.0", feedback: "0.1.0" } },
      },
    });
  });

  it.each([
    ["--chat-version", ["--theme-version", "0.1.0", "--feedback-version", "0.1.0"]],
    ["--theme-version", ["--chat-version", "0.18.0", "--feedback-version", "0.1.0"]],
    ["--feedback-version", ["--chat-version", "0.18.0", "--theme-version", "0.1.0"]],
  ])("TC2: --from registry without %s → error naming that flag, with usage", (flag, rest) => {
    const result = parseSmokeArgs(["vite", "--from", "registry", ...rest]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(flag);
      expect(result.error).toContain(USAGE);
    }
  });

  it("TC4: unknown fixture → error with usage", () => {
    const result = parseSmokeArgs(["remix", "--from", ".registry-build"]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('Unknown fixture "remix"');
      expect(result.error).toContain(USAGE);
    }
  });

  it("a missing --from value → error", () => {
    for (const argv of [["vite", "--from"], ["vite", "--from", "--version"], ["vite"]]) {
      const result = parseSmokeArgs(argv);
      expect(result.ok, argv.join(" ")).toBe(false);
    }
  });

  it("TC2: docker with a tarball directory → error that says docker needs --from registry, with no mention of auth", () => {
    const result = parseSmokeArgs(["docker", "--from", ".registry-build"]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("docker needs --from registry");
      expect(result.error).not.toMatch(/auth/i);
    }
  });

  it("TC3: --version is an unknown argument now", () => {
    const result = parseSmokeArgs(["vite", "--from", "registry", "--version", "0.1.0"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Unknown argument "--version"');
  });

  it("TC3: a version flag with a directory is an error, and a value that is not a version fails", () => {
    expect(parseSmokeArgs(["vite", "--from", ".registry-build", "--chat-version", "0.18.0"]).ok).toBe(false);
    const bad = parseSmokeArgs([
      "vite",
      "--from",
      "registry",
      "--chat-version",
      "0.18.0",
      "--theme-version",
      "0.1.0",
      "--feedback-version",
      "1.x",
    ]);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain("1.x");
  });
});

describe("findTarballs", () => {
  const CHAT = "shadowsongs-hub-chat-0.1.0.tgz";
  const CONTRACT = "shadowsongs-hub-chat-contract-0.1.0.tgz";
  const THEME = "shadowsongs-hub-theme-0.1.0.tgz";
  const FEEDBACK = "shadowsongs-hub-feedback-0.1.0.tgz";
  const ALL = [CHAT, CONTRACT, THEME, FEEDBACK];
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "smoke-tarballs-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    {
      case: "TC1: one tarball per package, chat-contract ignored → one path each, in SMOKE_PACKAGES order",
      files: ALL,
      names: [CHAT, THEME, FEEDBACK],
      error: undefined,
    },
    {
      case: "TC2: no feedback tarball → error names @shadowsongs-hub/feedback",
      files: [CHAT, CONTRACT, THEME],
      names: undefined,
      error: "@shadowsongs-hub/feedback",
    },
    {
      case: "TC2: two theme tarballs → error names @shadowsongs-hub/theme",
      files: [...ALL, "shadowsongs-hub-theme-0.2.0.tgz"],
      names: undefined,
      error: "@shadowsongs-hub/theme",
    },
  ])("$case", ({ files, names, error }) => {
    for (const file of files) writeFileSync(join(dir, file), "");
    if (error === undefined) {
      expect(findTarballs(dir, SMOKE_PACKAGES).map((path) => basename(path))).toEqual(names);
    } else {
      expect(() => findTarballs(dir, SMOKE_PACKAGES)).toThrow(error);
    }
  });
});

describe("peerSpecs", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "smoke-peers-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads the chat package's peer ranges as name@range", () => {
    const path = join(dir, "package.json");
    writeFileSync(path, JSON.stringify({ peerDependencies: { "@assistant-ui/react": "^0.15.31", react: "^19.0.0" } }));
    expect(peerSpecs(path)).toEqual(["@assistant-ui/react@^0.15.31", "react@^19.0.0"]);
  });
});
