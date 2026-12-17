#!/usr/bin/env node
/**
 * `chat-conformance --url <base> [--restart-cmd <command>] [--settle-timeout-ms <n>] [--attachments]`, or
 * `pnpm conformance ...` from this repo.
 *
 * Prints the schema version, then one line per check. Exits 0 when no check fails, 1 when a check
 * fails, and 2 on bad arguments. Skips print and do not change the exit code (D9).
 */
import { exec } from "node:child_process";
import { runConformance, type CheckResult } from "./run.ts";
import { SCHEMA_VERSION } from "./schema.ts";

const USAGE = [
  "usage: chat-conformance --url <base> [--restart-cmd <command>] [--settle-timeout-ms <n>] [--attachments]",
  "       pnpm conformance --url <base> [--restart-cmd <command>] [--settle-timeout-ms <n>] [--attachments]",
  "",
  "Runs the chat turn contract checks against the backend at <base>.",
  "  --url <base>              backend base URL (required)",
  "  --restart-cmd <command>   shell command that restarts the backend, for the restart checks",
  "  --settle-timeout-ms <n>   how long to wait for a settled state, 1 to 2147483647 (default 10000)",
  "  --attachments             run the attachments check, which sends images to the backend (no value)",
  "  -h, --help                print this usage and exit 0",
].join("\n");

/** Node's largest setTimeout delay. A larger value fires at once, so it is rejected here. */
const MAX_SETTLE_TIMEOUT_MS = 2147483647;

export interface CliArgs {
  url: string;
  restartCmd?: string;
  settleTimeoutMs: number;
  attachments: boolean;
}

/** Parses the arguments. Returns an error message when they are not valid. */
export function parseArgs(argv: string[]): CliArgs | string {
  const values = new Map<string, string>();
  let attachments = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--attachments") {
      attachments = true;
      continue;
    }
    const eq = arg.indexOf("=");
    const flag = eq >= 0 ? arg.slice(0, eq) : arg;
    if (flag === "--attachments") return `--attachments takes no value: ${arg}`;
    const value = eq >= 0 ? arg.slice(eq + 1) : argv[++i];
    if (!["--url", "--restart-cmd", "--settle-timeout-ms"].includes(flag)) return `unknown argument: ${arg}`;
    if (value === undefined || value === "") return `${flag} needs a value`;
    values.set(flag, value);
  }

  const url = values.get("--url");
  if (url === undefined) return "--url is required";
  try {
    new URL(url);
  } catch {
    return `--url is not a URL: ${url}`;
  }

  let settleTimeoutMs = 10000;
  const settle = values.get("--settle-timeout-ms");
  if (settle !== undefined) {
    const ms = Number(settle);
    if (!/^[1-9][0-9]*$/.test(settle) || !Number.isSafeInteger(ms) || ms > MAX_SETTLE_TIMEOUT_MS) {
      return `--settle-timeout-ms must be an integer from 1 to ${MAX_SETTLE_TIMEOUT_MS}: ${settle}`;
    }
    settleTimeoutMs = ms;
  }

  return { url, restartCmd: values.get("--restart-cmd"), settleTimeoutMs, attachments };
}

function runShell(command: string): Promise<void> {
  return new Promise((resolve, reject) => {
    exec(command, (error) => {
      if (error) reject(new Error(`restart command failed: ${error.message}`));
      else resolve();
    });
  });
}

export function formatLine(result: CheckResult): string {
  const status = result.status.toUpperCase().padEnd(4);
  const detail = result.detail ? ` - ${result.detail.replace(/\s*\n\s*/g, " ")}` : "";
  return `${status} ${result.name}${detail}`;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }

  const parsed = parseArgs(argv);
  if (typeof parsed === "string") {
    console.error(parsed);
    console.error(USAGE);
    process.exit(2);
  }

  const restartCmd = parsed.restartCmd;
  const results = await runConformance({
    baseUrl: parsed.url,
    restart: restartCmd === undefined ? undefined : () => runShell(restartCmd),
    settleTimeoutMs: parsed.settleTimeoutMs,
    attachments: parsed.attachments,
  });

  console.log(`contract schema version ${SCHEMA_VERSION}`);
  for (const result of results) console.log(formatLine(result));
  const failed = results.some((result) => result.status === "fail");
  process.exit(failed ? 1 : 0);
}

await main();
