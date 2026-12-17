/**
 * Builds a workspace package and packs it into a directory as `<scope>-<name>-<v>.tgz` (for
 * `@shadowsongs-hub/chat`, `shadowsongs-hub-chat-<v>.tgz`). Old tarballs of that package in the
 * directory are removed first, so one directory holds one tarball per package.
 * Usage: tsx scripts/pack-chat.ts <dest-dir>   (packs every workspace package in PACKAGE_DIRS)
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const CHAT_DIR = resolve(ROOT, "packages/chat");
export const CHAT_TARBALL = /^shadowsongs-hub-chat-.*\.tgz$/;
/** The publishable workspace packages, in publish order. */
export const PACKAGE_DIRS = [
  resolve(ROOT, "packages/chat-contract"),
  resolve(ROOT, "packages/chat"),
  resolve(ROOT, "packages/theme"),
  resolve(ROOT, "packages/feedback"),
];

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`\`${command} ${args.join(" ")}\` failed in ${cwd}`);
}

/**
 * The tarball name pattern for a package name: `@scope/name` -> `scope-name-<version>.tgz`. The
 * version must start with a digit, so `chat` does not match `chat-contract-<version>.tgz`.
 */
export function tarballPatternFor(name: string): RegExp {
  const stem = name.replace(/^@/, "").replace("/", "-");
  return new RegExp(`^${stem}-\\d.*\\.tgz$`);
}

/** Builds the workspace package in packageDir, packs it into destDir and returns the tarball path. */
export function packPackage(packageDir: string, destDir: string): string {
  const dir = resolve(packageDir);
  const dest = resolve(destDir);
  const { name } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name: string };
  const pattern = tarballPatternFor(name);
  mkdirSync(dest, { recursive: true });
  for (const file of readdirSync(dest)) {
    if (pattern.test(file)) rmSync(resolve(dest, file));
  }
  run("pnpm", ["run", "build"], dir);
  run("pnpm", ["pack", "--pack-destination", dest], dir);
  const tarballs = readdirSync(dest).filter((file) => pattern.test(file));
  if (tarballs.length !== 1) {
    throw new Error(`Expected one tarball for ${dir} in ${dest}, found: ${tarballs.join(", ") || "none"}`);
  }
  return resolve(dest, tarballs[0]!);
}

/** Builds and packs every package in PACKAGE_DIRS into destDir and returns the tarball paths. */
export function packAll(destDir: string): string[] {
  return PACKAGE_DIRS.map((packageDir) => packPackage(packageDir, destDir));
}

/** Builds the chat package, packs it into destDir and returns the tarball path. */
export function packChat(destDir: string): string {
  return packPackage(CHAT_DIR, destDir);
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const dest = process.argv[2];
  if (!dest) {
    console.error("Usage: tsx scripts/pack-chat.ts <dest-dir>");
    process.exit(2);
  }
  for (const tarball of packAll(dest)) console.log(`Packed ${tarball}`);
}
