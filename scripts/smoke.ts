/**
 * Installs the chat package into a fresh copy of a smoke fixture and builds it. The `docker`
 * fixture builds an image from the Vite fixture with the registry packages installed.
 *
 * Usage: tsx scripts/smoke.ts <vite|next|docker> --from <tarball-dir|registry>
 *          [--chat-version <v> --theme-version <v> --feedback-version <v>]
 *
 * `--from <dir>` installs the one chat, theme and feedback tarball in dir (`pnpm build` or
 * `pnpm smoke:next` writes them). `--from registry` installs `@shadowsongs-hub/chat`,
 * `@shadowsongs-hub/theme` and `@shadowsongs-hub/feedback` from npmjs.org, each at its own version.
 * No token is needed. The three versions are required with registry.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chatCssProblems } from "./chat-css.ts";
import { tarballPatternFor } from "./pack-chat.ts";

export const FIXTURES = ["vite", "next", "docker"] as const;
export type Fixture = (typeof FIXTURES)[number];
/** The version of each UI package to install from the registry. Chat and theme differ, so each has its own. */
export interface RegistryVersions {
  readonly chat: string;
  readonly theme: string;
  readonly feedback: string;
}
export type Source = { kind: "dir"; dir: string } | { kind: "registry"; versions: RegistryVersions };
export interface SmokeArgs {
  readonly fixture: Fixture;
  readonly source: Source;
}

export const USAGE =
  "Usage: tsx scripts/smoke.ts <vite|next|docker> --from <tarball-dir|registry> " +
  "[--chat-version <v> --theme-version <v> --feedback-version <v>]";
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
/** The flag that carries each registry version, by the key it fills in RegistryVersions. */
const VERSION_FLAGS = {
  "--chat-version": "chat",
  "--theme-version": "theme",
  "--feedback-version": "feedback",
} as const;

export type ParseResult = { ok: true; args: SmokeArgs } | { ok: false; error: string };

/** Parses the command line. A failure carries the message and the usage line. */
export function parseSmokeArgs(argv: readonly string[]): ParseResult {
  const fail = (message: string): ParseResult => ({ ok: false, error: `${message}\n${USAGE}` });
  const [fixtureName, ...rest] = argv;
  if (fixtureName === undefined) return fail("Missing fixture name.");
  if (!(FIXTURES as readonly string[]).includes(fixtureName)) {
    return fail(`Unknown fixture "${fixtureName}". Use vite, next or docker.`);
  }
  const fixture = fixtureName as Fixture;

  let from: string | undefined;
  const given: Partial<Record<keyof RegistryVersions, string>> = {};
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i]!;
    if (flag !== "--from" && !(flag in VERSION_FLAGS)) return fail(`Unknown argument "${flag}".`);
    const value = rest[i + 1];
    if (value === undefined || value === "" || value.startsWith("--")) return fail(`${flag} needs a value.`);
    if (flag === "--from") from = value;
    else given[VERSION_FLAGS[flag as keyof typeof VERSION_FLAGS]] = value;
    i++;
  }

  const versionFlags = Object.keys(VERSION_FLAGS) as Array<keyof typeof VERSION_FLAGS>;
  if (from === undefined) return fail("Missing --from <tarball-dir|registry>.");
  if (from === "registry") {
    const missing = versionFlags.filter((flag) => given[VERSION_FLAGS[flag]] === undefined);
    if (missing.length > 0) return fail(`--from registry needs ${missing.join(", ")}.`);
    for (const flag of versionFlags) {
      const value = given[VERSION_FLAGS[flag]]!;
      if (!VERSION.test(value)) return fail(`"${value}" is not a version such as 0.1.0.`);
    }
    const versions: RegistryVersions = { chat: given.chat!, theme: given.theme!, feedback: given.feedback! };
    return { ok: true, args: { fixture, source: { kind: "registry", versions } } };
  }
  const used = versionFlags.filter((flag) => given[VERSION_FLAGS[flag]] !== undefined);
  if (used.length > 0) return fail(`${used.join(", ")} only applies to --from registry.`);
  if (fixture === "docker") {
    return fail("docker needs --from registry. The image installs the published packages.");
  }
  return { ok: true, args: { fixture, source: { kind: "dir", dir: from } } };
}

// ---- Running commands -----------------------------------------------------------------------

export class SmokeError extends Error {}

/** Runs a command and prints its output. Throws when it fails. */
function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, {
    cwd,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 512,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) {
    throw new SmokeError(`\`${command} ${args.join(" ")}\` failed in ${cwd}`);
  }
}

// ---- Fixtures and installs ------------------------------------------------------------------

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SMOKE_DIR = resolve(ROOT, "smoke");
const WORK_DIR = resolve(ROOT, ".smoke");
const CHAT_MANIFEST = resolve(ROOT, "packages/chat/package.json");
const CHAT_NAME = "@shadowsongs-hub/chat";
const THEME_NAME = "@shadowsongs-hub/theme";
const FEEDBACK_NAME = "@shadowsongs-hub/feedback";
/** The packages each fixture installs. Chat-contract is not installed: no fixture imports it. */
export const SMOKE_PACKAGES = [CHAT_NAME, THEME_NAME, FEEDBACK_NAME];
const EXCLUDED = new Set(["node_modules", "dist", ".next"]);
/** The peer ranges the chat package declares, as `name@range` specs for pnpm add. */
export function peerSpecs(manifestPath: string = CHAT_MANIFEST): string[] {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { peerDependencies?: Record<string, string> };
  return Object.entries(manifest.peerDependencies ?? {}).map(([name, range]) => `${name}@${range}`);
}

/** Copies a fixture to a fresh directory, leaving out installed and built output. */
function copyFixture(from: string, to: string): void {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, filter: (src) => !EXCLUDED.has(basename(src)) });
}

/**
 * The one tarball in dir for each package name, in the order given. Throws a SmokeError that names
 * every package with no tarball or with more than one. Other tarballs in dir are ignored.
 */
export function findTarballs(dir: string, names: readonly string[]): string[] {
  const absolute = resolve(dir);
  if (!existsSync(absolute)) throw new SmokeError(`--from ${dir}: the directory does not exist.`);
  const files = readdirSync(absolute);
  const problems: string[] = [];
  const paths: string[] = [];
  for (const name of names) {
    const matches = files.filter((file) => tarballPatternFor(name).test(file));
    if (matches.length === 1) paths.push(resolve(absolute, matches[0]!));
    else if (matches.length === 0) problems.push(`No tarball for ${name}.`);
    else problems.push(`More than one tarball for ${name}: ${matches.join(", ")}. Keep one.`);
  }
  if (problems.length > 0) {
    throw new SmokeError(`${problems.join(" ")} In ${absolute}. Run pnpm build, or pnpm smoke:next.`);
  }
  return paths;
}

/** Installs the three packages and the peers into a fresh fixture copy. */
function installInto(appDir: string, source: Source): void {
  const peers = peerSpecs();
  run("pnpm", ["install", "--ignore-workspace"], appDir);
  if (source.kind === "dir") {
    run("pnpm", ["add", ...findTarballs(source.dir, SMOKE_PACKAGES), ...peers, "--ignore-workspace"], appDir);
  } else {
    const { chat, theme, feedback } = source.versions;
    const specs = [`${CHAT_NAME}@${chat}`, `${THEME_NAME}@${theme}`, `${FEEDBACK_NAME}@${feedback}`];
    run("pnpm", ["add", ...specs, ...peers, "--ignore-workspace"], appDir);
  }
}

/** Asserts the built CSS holds `.prose` and the chat-only class. Reads every CSS file under dir. */
function assertBuiltCss(outDir: string): void {
  const cssFiles = existsSync(outDir) ? cssUnder(outDir) : [];
  if (cssFiles.length === 0) throw new SmokeError(`No built CSS under ${outDir}.`);
  const css = cssFiles.map((file) => readFileSync(file, "utf8")).join("\n");
  const problems = chatCssProblems(css);
  if (problems.length > 0) throw new SmokeError(`Built CSS in ${outDir}: ${problems.join(" ")}`);
  console.log(`Built CSS in ${outDir} has .prose and the chat-only class.`);
}

function cssUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return cssUnder(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
}

/** Installs and builds the Vite or Next.js fixture. Returns the built app directory. */
function buildApp(fixture: "vite" | "next", source: Source): string {
  const appDir = join(WORK_DIR, fixture);
  copyFixture(join(SMOKE_DIR, fixture), appDir);
  installInto(appDir, source);
  run("pnpm", ["build"], appDir);
  const outDir = fixture === "next" ? join(appDir, ".next/static") : join(appDir, "dist/assets");
  assertBuiltCss(outDir);
  return appDir;
}

// ---- Docker ---------------------------------------------------------------------------------

/**
 * Writes the Vite fixture plus the Docker fixture into the build context, with the three UI
 * packages pinned to their registry versions. Nothing is copied in: the image installs them from
 * npmjs.org.
 */
function prepareDockerContext(versions: RegistryVersions): string {
  const ctx = join(WORK_DIR, "docker");
  copyFixture(join(SMOKE_DIR, "vite"), ctx);
  cpSync(join(SMOKE_DIR, "docker"), ctx, { recursive: true });
  const pkgPath = join(ctx, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { dependencies: Record<string, string> };
  pkg.dependencies[CHAT_NAME] = versions.chat;
  pkg.dependencies[THEME_NAME] = versions.theme;
  pkg.dependencies[FEEDBACK_NAME] = versions.feedback;
  for (const spec of peerSpecs()) {
    const at = spec.lastIndexOf("@");
    pkg.dependencies[spec.slice(0, at)] = spec.slice(at + 1);
  }
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  return ctx;
}

/** Builds the image from the registry packages. Throws when the build fails. */
function checkDocker(versions: RegistryVersions): void {
  const ctx = prepareDockerContext(versions);
  const tag = `chat-smoke-docker:${versions.chat}`.toLowerCase();
  try {
    run("docker", ["build", "-t", tag, ctx], ctx);
  } finally {
    spawnSync("docker", ["rmi", "-f", tag], { stdio: "ignore" });
  }
}

// ---- Main -----------------------------------------------------------------------------------

function main(argv: string[]): number {
  const parsed = parseSmokeArgs(argv);
  if (!parsed.ok) {
    console.error(parsed.error);
    return 1;
  }
  const { fixture, source } = parsed.args;

  if (fixture === "docker") {
    if (source.kind !== "registry") throw new SmokeError("docker needs --from registry.");
    checkDocker(source.versions);
    console.log("Docker image built from the registry packages.");
    return 0;
  }

  const appDir = buildApp(fixture, source);
  console.log(`Built ${fixture} app: ${appDir}`);
  return 0;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
