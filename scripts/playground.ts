/**
 * Installs the packed `@shadowsongs-hub/chat`, `@shadowsongs-hub/theme` and `@shadowsongs-hub/feedback`
 * packages into a fresh copy of the blank app in playground/, then:
 * `check` runs its typecheck, tests and build, and asserts that the CSS has all 17 themes, the
 * typography rules, the chat's own classes and the theme's utilities.
 * `dev` starts the Vite dev server.
 */
import { spawnSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CHAT_ONLY_CLASS } from "./chat-css";
import { packPackage } from "./pack-chat";
import { parseCustomProperties } from "../packages/theme/src/lib/tokens";
import { THEMES } from "../packages/theme/src/lib/themes";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BUILD_DIR = resolve(ROOT, ".registry-build");
const CHAT_DIR = resolve(ROOT, "packages/chat");
const THEME_DIR = resolve(ROOT, "packages/theme");
const FEEDBACK_DIR = resolve(ROOT, "packages/feedback");
const APP_DIR = resolve(ROOT, ".playground");


function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`\`${command} ${args.join(" ")}\` failed in ${cwd}`);
  }
}

/** Every file under dir, recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

/**
 * Builds and packs the chat, theme and feedback packages, copies playground/ to a fresh
 * .playground/, and installs them. The workspace tarballs go in last, so the lockfile in
 * playground/ never names them.
 */
function installPackages(): void {
  rmSync(BUILD_DIR, { recursive: true, force: true });
  const chatTarball = packPackage(CHAT_DIR, BUILD_DIR);
  const themeTarball = packPackage(THEME_DIR, BUILD_DIR);
  const feedbackTarball = packPackage(FEEDBACK_DIR, BUILD_DIR);

  rmSync(APP_DIR, { recursive: true, force: true });
  cpSync(resolve(ROOT, "playground"), APP_DIR, {
    recursive: true,
    filter: (src) => !["node_modules", "dist"].includes(basename(src)),
  });
  run("pnpm", ["install", "--ignore-workspace", "--frozen-lockfile"], APP_DIR);
  run("pnpm", ["add", chatTarball, themeTarball, feedbackTarball, "--ignore-workspace"], APP_DIR);
}

/** Asserts that the built CSS has a rule for every theme, the Nord background colour, typography, the chat's classes and the theme's utilities. */
function assertBuiltCss(): void {
  const assets = resolve(APP_DIR, "dist/assets");
  const css = readdirSync(assets)
    .filter((file) => file.endsWith(".css"))
    .map((file) => readFileSync(resolve(assets, file), "utf8"))
    .join("\n");

  const missing = THEMES.map((theme) => theme.id).filter(
    (id) => !new RegExp(`\\[data-theme=["']?${id}["']?\\]`).test(css),
  );
  if (missing.length > 0) throw new Error(`Built CSS has no rule for: ${missing.join(", ")}`);

  const themeCss = readFileSync(resolve(THEME_DIR, "src/theme.css"), "utf8");
  const nord = parseCustomProperties(themeCss).get('[data-theme="nord"]')?.["--background"];
  if (nord === undefined || !css.toLowerCase().includes(nord.toLowerCase())) {
    throw new Error(`Built CSS does not contain the Nord background ${nord ?? "(missing)"}`);
  }

  if (!/\.prose(?![\w-])/.test(css)) {
    throw new Error("Built CSS has no .prose rule. The @plugin \"@tailwindcss/typography\" line is missing.");
  }

  // The class must be in the chat's dist, and in no source the app scans. Otherwise the CSS could
  // hold it for another reason and the check would pass without the @source line.
  const chatDist = resolve(CHAT_DIR, "dist");
  const inChatDist = filesUnder(chatDist).some((file) => readFileSync(file, "utf8").includes(CHAT_ONLY_CLASS));
  if (!inChatDist) throw new Error(`"${CHAT_ONLY_CLASS}" is not in ${chatDist}. Pick another chat-only class.`);
  const inAppSource = filesUnder(resolve(APP_DIR, "src")).some((file) =>
    readFileSync(file, "utf8").includes(CHAT_ONLY_CLASS),
  );
  if (inAppSource) throw new Error(`"${CHAT_ONLY_CLASS}" is in the app source. Pick another chat-only class.`);
  if (!css.includes(`.${CHAT_ONLY_CLASS}`)) {
    throw new Error(`Built CSS has no .${CHAT_ONLY_CLASS} rule. The chat package's classes did not reach the built CSS.`);
  }

  if (!/\.text-success(?![\w-])/.test(css)) {
    throw new Error("Built CSS has no .text-success rule. The theme's @theme inline block did not reach Tailwind.");
  }

  console.log(`Built CSS has all ${THEMES.length} themes, the Nord background, .prose, .${CHAT_ONLY_CLASS} and .text-success.`);
}

function check(): void {
  installPackages();
  run("pnpm", ["run", "typecheck"], APP_DIR);
  run("pnpm", ["run", "test"], APP_DIR);
  run("pnpm", ["run", "build"], APP_DIR);
  assertBuiltCss();
}

function dev(): void {
  installPackages();
  run("pnpm", ["run", "dev"], APP_DIR);
}

const mode = process.argv[2];
if (mode === "check") check();
else if (mode === "dev") dev();
else {
  console.error("Usage: tsx scripts/playground.ts <dev|check>");
  process.exit(1);
}
