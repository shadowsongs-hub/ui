import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkVersions, DEFAULT_MANIFESTS, type PackageKey } from "./check-versions";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "check-versions-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function manifest(name: string, body: Record<string, unknown>): string {
  const path = join(dir, `${name}.json`);
  writeFileSync(path, JSON.stringify({ name, ...body }));
  return path;
}

/** Writes the four manifests with the given versions. Pass `null` to leave one without a version. */
function fourManifests(versions: Partial<Record<PackageKey, string | null>> = {}): Record<PackageKey, string> {
  const base: Record<PackageKey, string | null> = {
    chat: "0.18.0",
    chatContract: "0.18.0",
    theme: "0.1.0",
    feedback: "0.1.0",
    ...versions,
  };
  const paths = {} as Record<PackageKey, string>;
  for (const key of Object.keys(base) as PackageKey[]) {
    const version = base[key];
    paths[key] = manifest(key, version === null ? {} : { version });
  }
  return paths;
}

describe("checkVersions", () => {
  it("TC1: chat pair at 0.18.0 and independent theme and feedback at 0.1.0 pass, one version per package", () => {
    expect(checkVersions(fourManifests())).toEqual({
      ok: true,
      versions: { chat: "0.18.0", chatContract: "0.18.0", theme: "0.1.0", feedback: "0.1.0" },
    });
  });

  it("TC2: differing chat pair versions fail and the message names both", () => {
    const paths = fourManifests({ chatContract: "0.1.0" });
    const result = checkVersions(paths);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("0.18.0");
    expect(result.message).toContain("0.1.0");
    expect(result.message).toContain(paths.chat);
    expect(result.message).toContain(paths.chatContract);
  });

  it("TC3: a manifest without a version fails", () => {
    const paths = fourManifests({ chat: null });
    const result = checkVersions(paths);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain(`${paths.chat} has no version field`);
  });

  it("TC3: a theme manifest without a version, or a missing feedback manifest, fails and names that path", () => {
    const noVersion = fourManifests({ theme: null });
    const noVersionResult = checkVersions(noVersion);
    expect(noVersionResult.ok).toBe(false);
    if (!noVersionResult.ok) expect(noVersionResult.message).toContain(noVersion.theme);

    const missing = join(dir, "missing", "package.json");
    const missingResult = checkVersions({ ...fourManifests(), feedback: missing });
    expect(missingResult.ok).toBe(false);
    if (!missingResult.ok) expect(missingResult.message).toContain(missing);
  });

  it("TC4: a missing manifest fails and names its path", () => {
    const paths = fourManifests();
    const missing = join(dir, "missing", "package.json");
    const result = checkVersions({ ...paths, chatContract: missing });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain(missing);
  });

  it("checks the real package manifests in this repo", () => {
    expect(checkVersions(DEFAULT_MANIFESTS).ok).toBe(true);
  });
});
