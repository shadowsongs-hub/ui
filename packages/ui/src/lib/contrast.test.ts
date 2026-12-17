import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { contrastRatio, hexToRgb, relativeLuminance } from "./contrast";
import { parseCustomProperties, themeIdOfSelector } from "./tokens";
import { THEMES } from "./themes";

const css = readFileSync(fileURLToPath(new URL("../theme.css", import.meta.url)), "utf8");

describe("contrast maths", () => {
  it("reads #rgb and #rrggbb", () => {
    expect(hexToRgb("#fff")).toEqual([255, 255, 255]);
    expect(hexToRgb("#1e1e2e")).toEqual([30, 30, 46]);
  });

  it("rejects anything else", () => {
    expect(() => hexToRgb("oklch(1 0 0)")).toThrow();
    expect(() => hexToRgb("#ffff")).toThrow();
  });

  it("gives 0 for black, 1 for white and 21:1 for black on white", () => {
    expect(relativeLuminance("#000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 10);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
  });

  it("does not depend on the order of the two colours", () => {
    expect(contrastRatio("#37352f", "#ffffff")).toBeCloseTo(contrastRatio("#ffffff", "#37352f"));
  });

  it("gives 1:1 for a colour against itself", () => {
    expect(contrastRatio("#2383e2", "#2383e2")).toBeCloseTo(1, 10);
  });
});

describe("theme contrast in theme.css", () => {
  const rules = parseCustomProperties(css);

  it.each(THEMES.map((theme) => theme.id))("%s meets AA for text on both surfaces", (id) => {
    const block = rules.get(`[data-theme="${id}"]`);
    expect(block).toBeDefined();
    for (const surface of ["--sidebar", "--background", "--card", "--popover"]) {
      for (const text of ["--foreground", "--muted-foreground"]) {
        const ratio = contrastRatio(block![text], block![surface]);
        expect(ratio, `${id} ${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("checks every theme block, not only the table", () => {
    const ids = [...rules.keys()].map(themeIdOfSelector).filter((id) => id !== null);
    expect(ids).toHaveLength(THEMES.length);
  });
});
