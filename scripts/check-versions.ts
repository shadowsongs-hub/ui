/**
 * Reads the version of each published workspace package. The chat pair (`chat` and
 * `chat-contract`) is linked: they are released together, so a bump in one alone would publish only
 * one of them, and this check fails when their versions differ. `theme` and `feedback` are
 * independent: each has its own version and is only checked for a readable version.
 * Usage: tsx scripts/check-versions.ts
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

/** The four package manifests, by key. The chat pair comes first, in the order the check reports them. */
export const DEFAULT_MANIFESTS = {
  chat: resolve(ROOT, "packages/chat/package.json"),
  chatContract: resolve(ROOT, "packages/chat-contract/package.json"),
  theme: resolve(ROOT, "packages/theme/package.json"),
  feedback: resolve(ROOT, "packages/feedback/package.json"),
} as const;

export type PackageKey = keyof typeof DEFAULT_MANIFESTS;

export type VersionCheck =
  | { ok: true; versions: Record<PackageKey, string> }
  | { ok: false; message: string };

function readVersion(path: string): { version: string } | { error: string } {
  let manifest: { name?: unknown; version?: unknown };
  try {
    manifest = JSON.parse(readFileSync(path, "utf8")) as { name?: unknown; version?: unknown };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { error: `cannot read ${path}: ${reason}` };
  }
  if (typeof manifest.version !== "string" || manifest.version === "") {
    return { error: `${path} has no version field` };
  }
  return { version: manifest.version };
}

/**
 * Reads the version of every manifest. `ok` only when each one exists and has a version, and the
 * chat pair's two versions are equal.
 */
export function checkVersions(manifests: Record<PackageKey, string> = DEFAULT_MANIFESTS): VersionCheck {
  const versions = {} as Record<PackageKey, string>;
  for (const key of Object.keys(DEFAULT_MANIFESTS) as PackageKey[]) {
    const read = readVersion(manifests[key]);
    if ("error" in read) return { ok: false, message: read.error };
    versions[key] = read.version;
  }

  if (versions.chat !== versions.chatContract) {
    return {
      ok: false,
      message:
        `version mismatch: ${manifests.chat} is ${versions.chat} and ${manifests.chatContract} is ${versions.chatContract}. ` +
        "Bump both packages to the same version.",
    };
  }
  return { ok: true, versions };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const result = checkVersions();
  if (result.ok) {
    const names: Record<PackageKey, string> = {
      chat: "chat",
      chatContract: "chat-contract",
      theme: "theme",
      feedback: "feedback",
    };
    for (const key of Object.keys(DEFAULT_MANIFESTS) as PackageKey[]) {
      console.log(`${names[key]} ${result.versions[key]}`);
    }
    console.log(`Chat pair versions match: ${result.versions.chat}.`);
  } else {
    console.error(result.message);
    process.exit(1);
  }
}
