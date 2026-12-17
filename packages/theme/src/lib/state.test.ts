import { describe, expect, it } from "vitest";

import { resolveThemeConfig, storageKeys } from "./config";
import {
  defaultState,
  listedThemes,
  parseDarkTheme,
  parseLightTheme,
  parseMode,
  resolveKind,
  resolveTheme,
  selectTheme,
  stateFromStorage,
  type ThemeState,
} from "./state";
import { THEMES } from "./themes";

const config = resolveThemeConfig({ storagePrefix: "docs" });
const keys = storageKeys(config);
const DEFAULT_STATE = defaultState(config);

const system: ThemeState = { mode: "system", light: "obsidian-light", dark: "nord" };

describe("parse fallbacks", () => {
  it("accepts the three modes and defaults anything else to System", () => {
    expect(["light", "dark", "system"].map((raw) => parseMode(raw, config))).toEqual([
      "light",
      "dark",
      "system",
    ]);
    expect(parseMode(null, config)).toBe("system");
    expect(parseMode("neon", config)).toBe("system");
    expect(parseMode("Dark", config)).toBe("system");
  });

  it("accepts a theme of the right kind and falls back for the wrong kind", () => {
    expect(parseLightTheme("solarized-light", config)).toBe("solarized-light");
    expect(parseLightTheme("nord", config)).toBe("notion-light");
    expect(parseLightTheme("missing", config)).toBe("notion-light");
    expect(parseLightTheme(undefined, config)).toBe("notion-light");
    expect(parseDarkTheme("tokyo-night", config)).toBe("tokyo-night");
    expect(parseDarkTheme("gruvbox-light", config)).toBe("notion-dark");
    expect(parseDarkTheme(null, config)).toBe("notion-dark");
  });

  it("reads all three keys, with fallbacks", () => {
    const stored: Record<string, string> = {
      [keys.mode]: "light",
      [keys.light]: "nord",
      [keys.dark]: "dracula",
    };
    expect(stateFromStorage((key) => stored[key] ?? null, config)).toEqual({
      mode: "light",
      light: "notion-light",
      dark: "dracula",
    });
    expect(stateFromStorage(() => null, config)).toEqual(DEFAULT_STATE);
  });
});

describe("resolveTheme", () => {
  it("uses the OS setting only in System mode", () => {
    expect(resolveTheme(system, false)).toBe("obsidian-light");
    expect(resolveTheme(system, true)).toBe("nord");
    expect(resolveTheme({ ...system, mode: "light" }, true)).toBe("obsidian-light");
    expect(resolveTheme({ ...system, mode: "dark" }, false)).toBe("nord");
  });

  it("gives the kind of the resolved theme", () => {
    expect(resolveKind("system", true)).toBe("dark");
    expect(resolveKind("system", false)).toBe("light");
    expect(resolveKind("dark", false)).toBe("dark");
  });
});

describe("selectTheme", () => {
  it("in Light mode, selecting a dark theme sets the dark preference and switches to Dark", () => {
    const state = selectTheme({ ...DEFAULT_STATE, mode: "light" }, "catppuccin-mocha");
    expect(state).toEqual({ mode: "dark", light: "notion-light", dark: "catppuccin-mocha" });
  });

  it("in Dark mode, selecting a light theme switches to Light", () => {
    const state = selectTheme({ ...DEFAULT_STATE, mode: "dark" }, "rose-pine-dawn");
    expect(state).toEqual({ mode: "light", light: "rose-pine-dawn", dark: "notion-dark" });
  });

  it("in System mode, sets the preference of the kind and keeps System", () => {
    expect(selectTheme(system, "tokyo-night")).toEqual({ ...system, dark: "tokyo-night" });
    expect(selectTheme(system, "gruvbox-light")).toEqual({ ...system, light: "gruvbox-light" });
  });

  it("returns the same state for an unknown id", () => {
    expect(selectTheme(system, "nope")).toBe(system);
  });
});

describe("listedThemes", () => {
  it("lists the themes of the mode's kind, or both kinds in System", () => {
    expect(listedThemes("light").every((t) => t.kind === "light")).toBe(true);
    expect(listedThemes("light")).toHaveLength(6);
    expect(listedThemes("dark")).toHaveLength(11);
    expect(listedThemes("system")).toEqual(THEMES);
  });
});
