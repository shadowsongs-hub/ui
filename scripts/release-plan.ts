/**
 * Decides what the release workflow publishes. For each of the four packages, in publish order, it
 * asks the npmjs.org registry whether that package's own version exists. It fails, and publishes
 * nothing, when the registry answers with anything other than "published" or "not found".
 *
 * Usage: tsx scripts/release-plan.ts   (CI; writes published, to_publish, chat_version, theme_version
 * and feedback_version to $GITHUB_OUTPUT)
 */
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { checkVersions, DEFAULT_MANIFESTS, type PackageKey } from "./check-versions.ts";

export const REGISTRY = "https://registry.npmjs.org";

/**
 * The packages in publish order. chat-contract goes first because chat is consumed alongside it.
 * theme and feedback have no dependency on chat or on each other.
 */
export const PUBLISH_ORDER = [
  { key: "chatContract", name: "@shadowsongs-hub/chat-contract", dir: "packages/chat-contract" },
  { key: "chat", name: "@shadowsongs-hub/chat", dir: "packages/chat" },
  { key: "theme", name: "@shadowsongs-hub/theme", dir: "packages/theme" },
  { key: "feedback", name: "@shadowsongs-hub/feedback", dir: "packages/feedback" },
] as const satisfies ReadonlyArray<{ key: PackageKey; name: string; dir: string }>;

/** What `npm view <name>@<version> version` returned for one package, and the version asked for. */
export interface NpmViewResult {
  readonly name: string;
  readonly dir: string;
  readonly version: string;
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type PackageState =
  | { readonly state: "published" }
  | { readonly state: "missing" }
  | { readonly state: "error"; readonly message: string };

/** Classifies one `npm view` result at the version it asked for. Only exit 0 with that version, or a 404, is decided. */
export function classifyNpmView(result: NpmViewResult): PackageState {
  const spec = `${result.name}@${result.version}`;
  if (result.status === 0) {
    const printed = result.stdout.trim();
    if (printed === result.version) return { state: "published" };
    return { state: "error", message: `${spec}: npm view printed "${printed}" and exited 0.` };
  }
  if (/\bE404\b|404 Not Found/.test(result.stderr)) return { state: "missing" };
  const reason = result.stderr.trim().split("\n")[0] ?? "";
  return { state: "error", message: `${spec}: npm view exited ${result.status}. ${reason}`.trim() };
}

export type Plan =
  | { readonly ok: true; readonly toPublish: readonly string[] }
  | { readonly ok: false; readonly message: string };

/**
 * The publish plan. Each package is classified at its own version. The plan is an error when any
 * package's state is an error, so nothing is published while the registry answer is unclear.
 * toPublish holds the directories of the missing packages, in the order given.
 */
export function planRelease(results: readonly NpmViewResult[]): Plan {
  const errors: string[] = [];
  const toPublish: string[] = [];
  for (const result of results) {
    const state = classifyNpmView(result);
    if (state.state === "error") errors.push(state.message);
    else if (state.state === "missing") toPublish.push(result.dir);
  }
  if (errors.length > 0) return { ok: false, message: errors.join("\n") };
  return { ok: true, toPublish };
}

function npmView(name: string, dir: string, version: string): NpmViewResult {
  const result = spawnSync("npm", ["view", `${name}@${version}`, "version", "--registry", REGISTRY], {
    encoding: "utf8",
    env: process.env,
  });
  return { name, dir, version, status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function writeOutputs(values: Record<string, string>): void {
  const file = process.env.GITHUB_OUTPUT;
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join("");
  if (file) appendFileSync(file, lines);
  console.log(lines.trimEnd());
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const versions = checkVersions(DEFAULT_MANIFESTS);
  if (!versions.ok) {
    console.error(versions.message);
    process.exit(1);
  }
  const results = PUBLISH_ORDER.map((pkg) => npmView(pkg.name, pkg.dir, versions.versions[pkg.key]));
  const plan = planRelease(results);
  if (!plan.ok) {
    console.error(plan.message);
    process.exit(1);
  }
  writeOutputs({
    published: plan.toPublish.length > 0 ? "true" : "false",
    to_publish: plan.toPublish.join(" "),
    chat_version: versions.versions.chat,
    theme_version: versions.versions.theme,
    feedback_version: versions.versions.feedback,
  });
}
