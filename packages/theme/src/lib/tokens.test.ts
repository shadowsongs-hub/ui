import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { relativeLuminance } from "./contrast";
import { isDarkTheme, THEMES } from "./themes";
import { parseCustomProperties, themeIdOfSelector } from "./tokens";

const css = readFileSync(fileURLToPath(new URL("../theme.css", import.meta.url)), "utf8");
const rules = parseCustomProperties(css);
const rootTokens = rules.get(":root") ?? {};

const DARK_IDS = [
  "notion-dark",
  "obsidian-dark",
  "solarized-dark",
  "catppuccin-frappe",
  "catppuccin-macchiato",
  "catppuccin-mocha",
  "gruvbox-dark",
  "rose-pine",
  "nord",
  "dracula",
  "tokyo-night",
];

describe("theme blocks in theme.css", () => {
  it("has one [data-theme] block per theme in themes.ts, and no other", () => {
    const blockIds = [...rules.keys()]
      .map(themeIdOfSelector)
      .filter((id): id is string => id !== null);
    expect([...blockIds].sort()).toEqual(THEMES.map((t) => t.id).sort());
  });

  it("gives :root --code and --radius", () => {
    expect(rootTokens["--code"]).toBeDefined();
    expect(rootTokens["--radius"]).toBeDefined();
  });

  it.each(THEMES.map((theme) => theme.id))("%s sets every :root token except --radius", (id) => {
    const block = rules.get(`[data-theme="${id}"]`) ?? {};
    const missing = Object.keys(rootTokens).filter(
      (name) => name !== "--radius" && block[name] === undefined,
    );
    expect(missing).toEqual([]);
  });

  it("marks exactly the dark themes as dark", () => {
    const dark = THEMES.filter((t) => isDarkTheme(t.id)).map((t) => t.id);
    expect(dark).toEqual(DARK_IDS);
  });

  it.each(THEMES.map((theme) => theme.id))(
    "%s has 3-tier elevation, a separate --favorite, shadows and a hex --destructive",
    (id) => {
      const theme = THEMES.find((t) => t.id === id)!;
      const block = rules.get(`[data-theme="${id}"]`) ?? {};
      const lum = (token: string) => relativeLuminance(block[token]!);
      const [sidebar, background, card, popover] = ["--sidebar", "--background", "--card", "--popover"].map(lum);
      if (theme.kind === "dark") {
        expect(sidebar).toBeLessThan(background);
        expect(background).toBeLessThan(card);
        expect(card).toBeLessThan(popover);
      } else {
        expect(sidebar).toBeLessThan(background);
        expect(background).toBeLessThan(card);
        expect(card).toBeLessThanOrEqual(popover);
      }
      expect(block["--favorite"]!.toLowerCase()).not.toBe(block["--warning"]!.toLowerCase());
      for (const token of ["--shadow-md", "--shadow-lg", "--popover-highlight"]) {
        expect(block[token], token).toBeDefined();
      }
      expect(block["--destructive"]).toMatch(/^#[0-9a-f]{6}$/i);
    },
  );
});
