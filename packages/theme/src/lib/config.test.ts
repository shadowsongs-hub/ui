import { describe, expect, it } from "vitest";

import { resolveThemeConfig, storageKeys } from "./config";
import { themeInitScript } from "./init-script";
import { parseLightTheme, stateFromStorage } from "./state";

describe("resolveThemeConfig", () => {
  it("defaults to System with the Notion themes", () => {
    expect(resolveThemeConfig({ storagePrefix: "docs" })).toEqual({
      storagePrefix: "docs",
      defaultMode: "system",
      defaultLight: "notion-light",
      defaultDark: "notion-dark",
    });
  });

  it("names the keys after the prefix", () => {
    expect(storageKeys(resolveThemeConfig({ storagePrefix: "docs" }))).toEqual({
      mode: "docs.theme.mode",
      light: "docs.theme.light",
      dark: "docs.theme.dark",
    });
    expect(storageKeys(resolveThemeConfig({ storagePrefix: "console" })).dark).toBe(
      "console.theme.dark",
    );
  });

  it("accepts dotted prefixes", () => {
    expect(storageKeys(resolveThemeConfig({ storagePrefix: "app.v2" })).mode).toBe(
      "app.v2.theme.mode",
    );
  });

  it.each(["", " console", "con sole", "a..b", ".a", "a.", "a/b", 'a"b'])(
    "rejects the prefix %j",
    (storagePrefix) => {
      expect(() => resolveThemeConfig({ storagePrefix })).toThrow(/storagePrefix/);
    },
  );

  it("rejects an unknown default mode", () => {
    expect(() =>
      resolveThemeConfig({ storagePrefix: "x", defaultMode: "neon" as "light" }),
    ).toThrow(/defaultMode/);
  });

  it("rejects a default of the wrong kind or an unknown id", () => {
    expect(() => resolveThemeConfig({ storagePrefix: "x", defaultLight: "nord" })).toThrow(
      /defaultLight.*not a light theme/,
    );
    expect(() => resolveThemeConfig({ storagePrefix: "x", defaultDark: "gruvbox-light" })).toThrow(
      /defaultDark.*not a dark theme/,
    );
    expect(() =>
      resolveThemeConfig({ storagePrefix: "x", defaultDark: "nope" as "notion-dark" }),
    ).toThrow(/defaultDark/);
  });

  it("uses a custom default through state and the init script", () => {
    const config = resolveThemeConfig({
      storagePrefix: "x",
      defaultLight: "gruvbox-light",
      defaultMode: "dark",
    });
    expect(parseLightTheme("nord", config)).toBe("gruvbox-light");
    expect(stateFromStorage(() => null, config)).toEqual({
      mode: "dark",
      light: "gruvbox-light",
      dark: "notion-dark",
    });
    expect(themeInitScript(config)).toContain('"defaults":{"mode":"dark","light":"gruvbox-light"');
  });
});
