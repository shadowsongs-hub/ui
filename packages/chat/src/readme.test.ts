import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as chat from "./index.ts";

// The package README is the one consumer document for the chat. These checks fail when a heading,
// a runtime export or a Thread prop is missing from it.
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const thread = readFileSync(new URL("./components/Thread.tsx", import.meta.url), "utf8");

const HEADINGS = [
  "# @shadowsongs-hub/chat",
  "## Install",
  "### Packages",
  "### Docker",
  "### Vite",
  "### Next.js",
  "### Theme variables",
  "## Use the thread",
  "## Core behaviour",
  "## Optional features",
  "## Display adjustments",
  "## Chat turn contract",
  "## Common source",
  "## Adopting the package",
];

const LINKS = [
  "https://github.com/shadowsongs-hub/ui/blob/main/packages/chat-contract/chat-turn.openapi.json",
  "https://github.com/shadowsongs-hub/ui/blob/main/packages/chat-contract/README.md",
];

// Code spans are the inline `...` runs outside fenced blocks.
const codeSpans = [...readme.replace(/```[\s\S]*?```/g, "").matchAll(/`([^`\n]+)`/g)].map(
  (match) => match[1] ?? "",
);

function hasCodeSpan(name: string): boolean {
  const word = new RegExp(`(?<![\\w.])${name}(?![\\w])`);
  return codeSpans.some((span) => word.test(span));
}

/** The prop names of `Thread`, read from the destructured parameter list. */
function threadProps(): string[] {
  const start = "export function Thread({";
  const end = "}: {";
  const from = thread.indexOf(start);
  if (from === -1) throw new Error(`Thread.tsx: marker "${start}" not found`);
  const to = thread.indexOf(end, from);
  if (to === -1) throw new Error(`Thread.tsx: marker "${end}" not found after Thread`);
  const names = thread
    .slice(from + start.length, to)
    .split("\n")
    .map((line) => /^\s*([A-Za-z_$][\w$]*)/.exec(line)?.[1])
    .filter((name): name is string => name !== undefined);
  if (names.length === 0) throw new Error("Thread.tsx: no props found between the markers");
  return names;
}

describe("packages/chat/README.md", () => {
  it("has every required heading", () => {
    const lines = readme.split("\n");
    for (const heading of HEADINGS) {
      expect(lines, `missing heading "${heading}"`).toContain(heading);
    }
  });

  it("names every runtime export in a code span", () => {
    for (const name of Object.keys(chat)) {
      expect(hasCodeSpan(name), `runtime export "${name}" is not in a code span`).toBe(true);
    }
  });

  it("names every Thread prop in a code span", () => {
    const props = threadProps();
    expect(props).toHaveLength(39);
    for (const prop of props) {
      expect(hasCodeSpan(prop), `Thread prop "${prop}" is not in a code span`).toBe(true);
    }
  });

  it("links the schema and the conformance guide by absolute URL", () => {
    for (const link of LINKS) {
      expect(readme, `missing link ${link}`).toContain(`](${link})`);
    }
  });
});
