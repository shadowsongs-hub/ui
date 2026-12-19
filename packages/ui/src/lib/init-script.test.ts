import { describe, expect, it } from "vitest";

import { resolveThemeConfig, storageKeys, type ThemeConfig } from "./config";
import { themeInitScript } from "./init-script";

const config = resolveThemeConfig({ storagePrefix: "docs" });
const keys = storageKeys(config);

/** Runs the script against a fake window and document, and returns what it wrote. */
function run(stored: Record<string, string>, osDark: boolean, active: ThemeConfig = config) {
  const root = {
    dataset: {} as Record<string, string>,
    classes: new Set<string>(),
    classList: {
      toggle(name: string, force: boolean) {
        if (force) root.classes.add(name);
        else root.classes.delete(name);
      },
    },
  };
  const fakeWindow = {
    localStorage: { getItem: (key: string) => stored[key] ?? null },
    matchMedia: () => ({ matches: osDark }),
  };
  new Function("window", "document", themeInitScript(active))(fakeWindow, {
    documentElement: root,
  });
  return { theme: root.dataset.theme, dark: root.classes.has("dark") };
}

describe("themeInitScript", () => {
  it("defaults to System with the Notion themes", () => {
    expect(run({}, false)).toEqual({ theme: "notion-light", dark: false });
    expect(run({}, true)).toEqual({ theme: "notion-dark", dark: true });
  });

  it("applies the stored mode and the preference of its kind", () => {
    const stored = {
      [keys.mode]: "dark",
      [keys.light]: "gruvbox-light",
      [keys.dark]: "nord",
    };
    expect(run(stored, false)).toEqual({ theme: "nord", dark: true });
    expect(run({ ...stored, [keys.mode]: "light" }, true)).toEqual({
      theme: "gruvbox-light",
      dark: false,
    });
  });

  it("reads System against the OS setting", () => {
    const stored = { [keys.mode]: "system", [keys.dark]: "dracula" };
    expect(run(stored, true)).toEqual({ theme: "dracula", dark: true });
    expect(run(stored, false)).toEqual({ theme: "notion-light", dark: false });
  });

  it("falls back to the default for a wrong-kind or unknown stored theme", () => {
    const stored = { [keys.mode]: "light", [keys.light]: "nord" };
    expect(run(stored, false)).toEqual({ theme: "notion-light", dark: false });
    expect(run({ [keys.mode]: "neon" }, false)).toEqual({
      theme: "notion-light",
      dark: false,
    });
  });

  it("reads the keys of its own prefix only", () => {
    const consoleApp = resolveThemeConfig({ storagePrefix: "console" });
    const stored = {
      "console.theme.mode": "dark",
      "console.theme.dark": "nord",
      "docs.theme.mode": "light",
      "docs.theme.light": "gruvbox-light",
    };
    expect(run(stored, false, consoleApp)).toEqual({ theme: "nord", dark: true });
  });

  it("falls back to the default for a stored theme outside the config's list", () => {
    const subset = resolveThemeConfig({
      storagePrefix: "docs",
      themes: ["gruvbox-light", "gruvbox-dark"],
    });
    const stored = { [keys.mode]: "dark", [keys.light]: "nord", [keys.dark]: "nord" };
    expect(run(stored, false, subset)).toEqual({ theme: "gruvbox-dark", dark: true });
  });

  it("uses the defaults when storage throws", () => {
    const root = { dataset: {} as Record<string, string>, classList: { toggle: () => {} } };
    const broken = {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
      },
      matchMedia: () => ({ matches: false }),
    };
    new Function("window", "document", themeInitScript(config))(broken, { documentElement: root });
    expect(root.dataset.theme).toBe("notion-light");
  });
});
