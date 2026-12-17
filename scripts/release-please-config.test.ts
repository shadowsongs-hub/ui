import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  checkBootstrapSha,
  checkChangelogSections,
  checkLinkedVersions,
  checkManifestVersions,
  checkPackages,
} from "./release-please-config";

/** The package.json version of each of the four packages, by path. */
function packageVersionsFromFiles(): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const path of ["packages/chat", "packages/chat-contract", "packages/theme", "packages/feedback"]) {
    versions[path] = (readJson(resolve(ROOT, path, "package.json")) as { version: string }).version;
  }
  return versions;
}

const ROOT = resolve(import.meta.dirname, "..");

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** A config that passes every check. Tests change one field at a time. */
function validConfig(): Record<string, unknown> {
  return {
    "release-type": "node",
    "bootstrap-sha": "4a91b8993348efe7d8bf3bf258f8891816e7c644",
    packages: {
      "packages/chat-contract": { component: "chat-contract", "changelog-path": "CHANGELOG.md" },
      "packages/chat": { component: "chat", "changelog-path": "CHANGELOG.md" },
      "packages/theme": { component: "theme", "changelog-path": "CHANGELOG.md" },
      "packages/feedback": { component: "feedback", "changelog-path": "CHANGELOG.md" },
    },
    plugins: [{ type: "linked-versions", groupName: "chat", components: ["chat", "chat-contract"] }],
    "changelog-sections": validSections(),
  };
}

/** The changelog-sections list that passes checkChangelogSections. */
function validSections(): Array<Record<string, unknown>> {
  return [
    { type: "feat", section: "Features" },
    { type: "fix", section: "Bug Fixes" },
    { type: "docs", section: "Documentation", hidden: true },
    { type: "refactor", section: "Refactoring", hidden: true },
    { type: "test", section: "Tests", hidden: true },
    { type: "chore", section: "Chores", hidden: true },
    { type: "ci", section: "CI", hidden: true },
  ];
}

describe("release-please config", () => {
  it("TC1: real config and manifest pass, each package.json at its manifest version", () => {
    const config = readJson(resolve(ROOT, "release-please-config.json"));
    const manifest = readJson(resolve(ROOT, ".release-please-manifest.json"));

    expect(checkPackages(config)).toEqual([]);
    expect(checkLinkedVersions(config)).toEqual([]);
    expect(checkBootstrapSha(config)).toEqual([]);
    expect(checkChangelogSections(config)).toEqual([]);
    expect(checkManifestVersions(manifest, packageVersionsFromFiles())).toEqual([]);
  });

  describe("checkChangelogSections", () => {
    it("TC8: a visible docs section fails and names docs", () => {
      const config = validConfig();
      config["changelog-sections"] = validSections().map((s) =>
        s.type === "docs" ? { type: "docs", section: "Documentation" } : s,
      );
      const problems = checkChangelogSections(config).join("\n");
      expect(problems.length).toBeGreaterThan(0);
      expect(problems).toContain("docs");
    });

    it("TC8: a bump key fails", () => {
      const config = validConfig();
      config["changelog-sections"] = validSections().map((s) =>
        s.type === "feat" ? { ...s, bump: "minor" } : s,
      );
      const problems = checkChangelogSections(config).join("\n");
      expect(problems.length).toBeGreaterThan(0);
      expect(problems).toContain("bump");
      expect(problems).toContain("feat");
    });

    it("TC8: a hidden feat fails and names feat", () => {
      const config = validConfig();
      config["changelog-sections"] = validSections().map((s) =>
        s.type === "feat" ? { ...s, hidden: true } : s,
      );
      expect(checkChangelogSections(config).join("\n")).toContain("feat");
    });

    it("TC8: the valid list passes", () => {
      expect(checkChangelogSections(validConfig())).toEqual([]);
    });
  });

  describe("checkPackages", () => {
    it.each(["packages/chat-contract", "packages/theme", "packages/feedback"])(
      "TC2: config without %s fails and names it",
      (path) => {
        const config = validConfig();
        const packages = config.packages as Record<string, unknown>;
        delete packages[path];
        const problems = checkPackages(config);
        expect(problems.length).toBeGreaterThan(0);
        expect(problems.join("\n")).toContain(path);
      },
    );

    it("TC3: a package with no component or a different component name fails", () => {
      const missing = validConfig();
      (missing.packages as Record<string, Record<string, unknown>>)["packages/chat"] = {
        "changelog-path": "CHANGELOG.md",
      };
      expect(checkPackages(missing).join("\n")).toContain("packages/chat");

      const renamed = validConfig();
      (renamed.packages as Record<string, Record<string, unknown>>)["packages/chat-contract"] = {
        component: "contract",
      };
      const problems = checkPackages(renamed).join("\n");
      expect(problems).toContain("packages/chat-contract");
      expect(problems).toContain("contract");
    });
  });

  describe("checkLinkedVersions", () => {
    it("TC4: a missing linked-versions plugin fails", () => {
      const config = validConfig();
      delete config.plugins;
      expect(checkLinkedVersions(config).length).toBeGreaterThan(0);
    });

    it("TC4: a linked-versions plugin that names one component fails", () => {
      const config = validConfig();
      config.plugins = [{ type: "linked-versions", groupName: "chat", components: ["chat"] }];
      const problems = checkLinkedVersions(config).join("\n");
      expect(problems).toContain("chat-contract");
    });

    it("TC3: a linked-versions plugin that names theme fails and names theme", () => {
      const config = validConfig();
      config.plugins = [
        { type: "linked-versions", groupName: "chat", components: ["chat", "chat-contract", "theme"] },
      ];
      const problems = checkLinkedVersions(config).join("\n");
      expect(problems).toContain('names component "theme"');
    });
  });

  describe("checkBootstrapSha", () => {
    it("TC5: a missing bootstrap-sha fails", () => {
      const config = validConfig();
      delete config["bootstrap-sha"];
      expect(checkBootstrapSha(config).length).toBeGreaterThan(0);
    });

    it("TC5: a bootstrap-sha that is not 40 lowercase hex characters fails", () => {
      const bad = [
        "4a91b89",
        "4a91b8993348efe7d8bf3bf258f8891816e7c64",
        "4a91b8993348efe7d8bf3bf258f8891816e7c644a",
        "4a91b8993348efe7d8bf3bf258f8891816e7c64g",
        "4A91B8993348EFE7D8BF3BF258F8891816E7C644",
        "x".repeat(40),
        "",
        1234567,
      ];
      for (const value of bad) {
        const config = validConfig();
        config["bootstrap-sha"] = value;
        expect(checkBootstrapSha(config).length, `value ${JSON.stringify(value)}`).toBeGreaterThan(0);
      }
    });

    it("TC5: 40 hex characters pass", () => {
      const config = validConfig();
      config["bootstrap-sha"] = "0123456789abcdef0123456789abcdef01234567";
      expect(checkBootstrapSha(config)).toEqual([]);
    });
  });

  describe("checkManifestVersions", () => {
    const manifest = {
      "packages/chat": "0.18.0",
      "packages/chat-contract": "0.18.0",
      "packages/theme": "0.1.0",
      "packages/feedback": "0.1.0",
    };
    const matching = {
      "packages/chat": "0.18.0",
      "packages/chat-contract": "0.18.0",
      "packages/theme": "0.1.0",
      "packages/feedback": "0.1.0",
    };

    it("TC6: manifest versions that differ from each other fail and name both", () => {
      const problems = checkManifestVersions(
        { ...manifest, "packages/chat-contract": "0.19.0" },
        matching,
      ).join("\n");
      expect(problems).toContain("0.18.0");
      expect(problems).toContain("0.19.0");
    });

    it("TC7: manifest version that differs from a package.json version fails and names both values", () => {
      const problems = checkManifestVersions(manifest, { ...matching, "packages/chat": "0.18.1" }).join("\n");
      expect(problems).toContain("0.18.0");
      expect(problems).toContain("0.18.1");
    });

    it("TC4: theme manifest 0.2.0 with theme package.json 0.1.0 fails and names both values", () => {
      const problems = checkManifestVersions(
        { ...manifest, "packages/theme": "0.2.0" },
        matching,
      ).join("\n");
      expect(problems).toContain("0.2.0");
      expect(problems).toContain("0.1.0");
      expect(problems).toContain("packages/theme");
    });

    it("TC4: chat 0.18.0 and theme 0.1.0, each matching its package.json, pass", () => {
      expect(checkManifestVersions(manifest, matching)).toEqual([]);
    });
  });
});
