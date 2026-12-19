import { describe, expect, it } from "vitest";

import { allowedThemes, resolveThemeConfig, storageKeys } from "./config";
import { themeInitScript } from "./init-script";
import { parseLightTheme, stateFromStorage } from "./state";
import { THEMES, type ThemeId } from "./themes";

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

describe("resolveThemeConfig themes allowlist", () => {
  it("keeps the table order and the Notion defaults when they are listed", () => {
    expect(
      resolveThemeConfig({
        storagePrefix: "x",
        themes: ["nord", "gruvbox-light", "notion-dark", "notion-light"],
      }),
    ).toEqual({
      storagePrefix: "x",
      defaultMode: "system",
      defaultLight: "notion-light",
      defaultDark: "notion-dark",
      themes: ["notion-light", "gruvbox-light", "notion-dark", "nord"],
    });
  });

  it("picks the first listed theme of each kind when the Notion defaults are not listed", () => {
    const config = resolveThemeConfig({
      storagePrefix: "x",
      themes: ["gruvbox-light", "gruvbox-dark"],
    });
    expect(config.defaultLight).toBe("gruvbox-light");
    expect(config.defaultDark).toBe("gruvbox-dark");
    expect(allowedThemes(config).map((theme) => theme.id)).toEqual([
      "gruvbox-light",
      "gruvbox-dark",
    ]);
  });

  it.each([
    [["nope", "gruvbox-light", "gruvbox-dark"], /"nope" is not a theme/],
    [["nord", "gruvbox-light", "nord"], /"nord" is listed twice/],
    [[], /no light theme/],
    [["nord"], /no light theme/],
    [["gruvbox-light"], /no dark theme/],
  ])("rejects the list %j", (themes, message) => {
    expect(() => resolveThemeConfig({ storagePrefix: "x", themes: themes as ThemeId[] })).toThrow(
      message,
    );
  });

  it("rejects an explicit default that the list leaves out", () => {
    expect(() =>
      resolveThemeConfig({
        storagePrefix: "x",
        themes: ["gruvbox-light", "gruvbox-dark"],
        defaultLight: "notion-light",
      }),
    ).toThrow(/defaultLight: "notion-light" is not in themes/);
  });

  it("gives the resolved config no themes key when the input omits it", () => {
    expect(allowedThemes(resolveThemeConfig({ storagePrefix: "x" }))).toEqual(THEMES);
    expect(resolveThemeConfig({ storagePrefix: "x" })).not.toHaveProperty("themes");
  });
});
