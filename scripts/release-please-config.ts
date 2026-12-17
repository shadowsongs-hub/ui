/**
 * Drift checks for the release-please setup (design D8). Each check takes parsed JSON and returns
 * a list of problems. An empty list means the check passes.
 * The checks run in scripts/release-please-config.test.ts against the real files.
 */

/**
 * The four released packages, by path. Each must be listed in the config with its component. The
 * chat pair is linked; theme and feedback release on their own.
 */
const PACKAGES: Record<string, string> = {
  "packages/chat": "chat",
  "packages/chat-contract": "chat-contract",
  "packages/theme": "theme",
  "packages/feedback": "feedback",
};

/** The components the linked-versions plugin must name: the chat pair. */
const LINKED_COMPONENTS = ["chat", "chat-contract"];
/** Components that must stay out of the linked group: they release independently. */
const INDEPENDENT_COMPONENTS = ["theme", "feedback"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The config must list exactly the four packages, each with its component name. */
export function checkPackages(config: unknown): string[] {
  const packages = isRecord(config) ? config.packages : undefined;
  if (!isRecord(packages)) return ["release-please-config.json has no packages object"];

  const problems: string[] = [];
  for (const path of Object.keys(packages)) {
    if (!(path in PACKAGES)) problems.push(`release-please-config.json lists unexpected package ${path}`);
  }
  for (const [path, component] of Object.entries(PACKAGES)) {
    const entry = packages[path];
    if (!isRecord(entry)) {
      problems.push(`release-please-config.json does not list ${path}`);
    } else if (entry.component !== component) {
      problems.push(
        `release-please-config.json ${path} has component ${JSON.stringify(entry.component)}, expected "${component}"`,
      );
    }
  }
  return problems;
}

/**
 * The linked-versions plugin must exist, name both chat components and name neither theme nor
 * feedback. Theme and feedback are independent, so a link would tie their versions to chat.
 */
export function checkLinkedVersions(config: unknown): string[] {
  const plugins = isRecord(config) && Array.isArray(config.plugins) ? config.plugins : [];
  const linked = plugins.find((p) => isRecord(p) && p.type === "linked-versions");
  if (!isRecord(linked)) return ["release-please-config.json has no linked-versions plugin"];

  const components = Array.isArray(linked.components) ? linked.components : [];
  const missing = LINKED_COMPONENTS.filter((c) => !components.includes(c));
  const problems = missing.map(
    (c) => `linked-versions plugin does not name component "${c}" (components: ${JSON.stringify(components)})`,
  );
  for (const c of INDEPENDENT_COMPONENTS) {
    if (components.includes(c)) {
      problems.push(`linked-versions plugin names component "${c}", which must release independently`);
    }
  }
  return problems;
}

/**
 * bootstrap-sha must be a full commit SHA of exactly 40 lowercase hex characters. release-please
 * matches it against full SHAs and ignores a short one.
 */
export function checkBootstrapSha(config: unknown): string[] {
  const sha = isRecord(config) ? config["bootstrap-sha"] : undefined;
  if (sha === undefined) return ["release-please-config.json has no bootstrap-sha"];
  if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) {
    return [
      `bootstrap-sha ${JSON.stringify(sha)} is not 40 hex characters (a full commit SHA; release-please ignores a short one)`,
    ];
  }
  return [];
}

/**
 * The manifest must list every package. Each version must equal that package's package.json
 * version, and the chat pair must equal each other. A hand-made bump in one place shows up here.
 * `packageVersions` maps each package path to its package.json version.
 */
export function checkManifestVersions(manifest: unknown, packageVersions: Record<string, string>): string[] {
  const entries = isRecord(manifest) ? manifest : {};
  const problems: string[] = [];
  const versions: Record<string, string | undefined> = {};

  for (const path of Object.keys(PACKAGES)) {
    const value = entries[path];
    if (typeof value !== "string") {
      problems.push(`.release-please-manifest.json has no version for ${path}`);
    }
    versions[path] = typeof value === "string" ? value : undefined;
  }

  const [chatManifest, contractManifest] = [versions["packages/chat"], versions["packages/chat-contract"]];
  if (chatManifest !== undefined && contractManifest !== undefined && chatManifest !== contractManifest) {
    problems.push(
      `manifest versions differ: packages/chat is ${chatManifest} and packages/chat-contract is ${contractManifest}`,
    );
  }

  for (const path of Object.keys(PACKAGES)) {
    const manifestVersion = versions[path];
    const packageVersion = packageVersions[path];
    if (manifestVersion !== undefined && manifestVersion !== packageVersion) {
      problems.push(
        `manifest version ${manifestVersion} for ${path} differs from ${path}/package.json version ${packageVersion}`,
      );
    }
  }
  return problems;
}

/** Only feat and fix may be visible. release-please opens a release for any visible section. */
const VISIBLE_TYPES = ["feat", "fix"];

/**
 * changelog-sections must not carry `bump` keys, since release-please ignores them. Every type
 * other than feat and fix must be hidden, since a visible section makes release-please open a
 * release. feat and fix must be present and visible.
 */
export function checkChangelogSections(config: unknown): string[] {
  const sections = isRecord(config) ? config["changelog-sections"] : undefined;
  if (!Array.isArray(sections)) return ["release-please-config.json has no changelog-sections array"];

  const problems: string[] = [];
  const seen = new Set<string>();
  for (const entry of sections) {
    if (!isRecord(entry)) {
      problems.push(`changelog-sections has a non-object entry ${JSON.stringify(entry)}`);
      continue;
    }
    const type = entry.type;
    const label = JSON.stringify(type);
    if (typeof type === "string") seen.add(type);
    if ("bump" in entry) {
      problems.push(`changelog-sections type ${label} has a bump key, which release-please ignores; remove it`);
    }
    if (typeof type === "string" && VISIBLE_TYPES.includes(type)) {
      if (entry.hidden === true) {
        problems.push(`changelog-sections type ${type} must not be hidden`);
      }
    } else if (entry.hidden !== true) {
      problems.push(
        `changelog-sections type ${label} is visible; set "hidden": true, since a visible section opens a release`,
      );
    }
  }
  for (const type of VISIBLE_TYPES) {
    if (!seen.has(type)) problems.push(`changelog-sections has no entry for type ${type}`);
  }
  return problems;
}
