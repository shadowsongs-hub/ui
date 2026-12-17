import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { startStub, type StubHandle } from "../stub/server";
import { CHECK_NAMES } from "./run";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const TSX = resolve(ROOT, "node_modules/.bin/tsx");
const CLI = resolve(ROOT, "packages/chat-contract/src/conformance/cli.ts");
const CLI_TIMEOUT_MS = 30_000;

let stub: StubHandle | undefined;

afterEach(async () => {
  await stub?.close();
  stub = undefined;
});

function runCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolveRun) => {
    execFile(TSX, [CLI, ...args], { cwd: ROOT, timeout: CLI_TIMEOUT_MS }, (error, stdout, stderr) => {
      const code = error && typeof error.code === "number" ? error.code : error ? 1 : 0;
      resolveRun({ code, stdout, stderr });
    });
  });
}

describe("conformance CLI (4.5)", () => {
  // retry: timing checks can miss on a loaded host (R2).
  it(
    "against a clean stub: exit 0, the schema version, and one line per check",
    { timeout: CLI_TIMEOUT_MS, retry: 2 },
    async () => {
      stub = await startStub();
      const { code, stdout } = await runCli(["--url", stub.url]);
      expect(code).toBe(0);
      const lines = stdout.trimEnd().split("\n");
      expect(lines[0]).toBe("contract schema version 1.7.0");
      expect(lines.slice(1)).toHaveLength(CHECK_NAMES.length);
      CHECK_NAMES.forEach((name, i) => {
        expect(lines[i + 1]).toMatch(new RegExp(`^(PASS|SKIP) +${name}( |$)`));
      });
    },
  );

  it(
    "against a stub with a fault: exit 1, and the failing check is named",
    async () => {
      stub = await startStub({ faults: { detailErrorShape: true } });
      const { code, stdout } = await runCli(["--url", stub.url]);
      expect(code).toBe(1);
      expect(stdout).toMatch(/^FAIL +errors( |$)/m);
    },
    CLI_TIMEOUT_MS,
  );

  it(
    "--restart-cmd runs its shell command, and the restart check passes",
    { timeout: CLI_TIMEOUT_MS, retry: 2 },
    async () => {
      stub = await startStub();
      const dir = mkdtempSync(join(tmpdir(), "chat-conformance-"));
      try {
        const file = join(dir, "restarted");
        const { code, stdout } = await runCli(["--url", stub.url, "--restart-cmd", `touch ${JSON.stringify(file)}`]);
        expect(code).toBe(0);
        expect(existsSync(file)).toBe(true);
        expect(stdout).toMatch(/^PASS +restart( |$)/m);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.each([["--help"], ["-h"]])(
    "%s: exit 0 and the usage on stdout, without running a check",
    async (flag) => {
      const { code, stdout, stderr } = await runCli([flag]);
      expect(code).toBe(0);
      expect(stdout).toContain("usage: chat-conformance --url <base>");
      expect(stdout).toContain("pnpm conformance --url <base>");
      expect(stdout).not.toContain("contract schema version");
      expect(stderr).toBe("");
    },
    CLI_TIMEOUT_MS,
  );

  it(
    "without --url: exit 2 and the usage on stderr",
    async () => {
      const { code, stderr } = await runCli([]);
      expect(code).toBe(2);
      expect(stderr).toContain("usage: chat-conformance --url <base>");
    },
    CLI_TIMEOUT_MS,
  );

  it(
    "--settle-timeout-ms above Node's timer limit: exit 2 and the usage on stderr",
    async () => {
      const { code, stderr } = await runCli([
        "--url",
        "http://127.0.0.1:1",
        "--settle-timeout-ms",
        "99999999999999999999",
      ]);
      expect(code).toBe(2);
      expect(stderr).toContain("--settle-timeout-ms must be an integer from 1 to 2147483647");
      expect(stderr).toContain("usage: chat-conformance --url <base>");
    },
    CLI_TIMEOUT_MS,
  );

  it(
    "--attachments runs the attachments check, and it passes against the stub",
    { timeout: CLI_TIMEOUT_MS, retry: 2 },
    async () => {
      stub = await startStub();
      const { code, stdout } = await runCli(["--url", stub.url, "--attachments"]);
      expect(code).toBe(0);
      expect(stdout).toMatch(/^PASS +attachments( |$)/m);
    },
  );

  it(
    "without --attachments, the attachments check is skipped with the D11 detail",
    { timeout: CLI_TIMEOUT_MS, retry: 2 },
    async () => {
      stub = await startStub();
      const { stdout } = await runCli(["--url", stub.url]);
      expect(stdout).toContain("SKIP attachments - attachments not requested (pass --attachments to run it)");
    },
  );

  it(
    "--attachments=x: exit 2 and the usage on stderr, because the flag takes no value",
    async () => {
      const { code, stderr } = await runCli(["--url", "http://127.0.0.1:1", "--attachments=x"]);
      expect(code).toBe(2);
      expect(stderr).toContain("--attachments takes no value");
      expect(stderr).toContain("usage: chat-conformance --url <base>");
    },
    CLI_TIMEOUT_MS,
  );

  it(
    "--help lists --attachments in the usage",
    async () => {
      const { stdout } = await runCli(["--help"]);
      expect(stdout).toContain("--attachments");
    },
    CLI_TIMEOUT_MS,
  );
});
