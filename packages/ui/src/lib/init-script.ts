import { allowedThemes, storageKeys, type ThemeConfig } from "./config.ts";
import { THEME_MODES } from "./themes.ts";

/**
 * The inline script for `<head>`. It runs before paint, so the first frame already shows the
 * stored theme. It sets `data-theme` on `<html>` and toggles the `dark` class to match the
 * theme's kind. Its rules follow `state.ts`, and the lists come from `themes.ts`, so they
 * are not written out here.
 */
export function themeInitScript(config: ThemeConfig): string {
  // `<` is escaped so a value can never close the surrounding <script> element.
  const json = JSON.stringify({
    keys: storageKeys(config),
    modes: THEME_MODES,
    kinds: Object.fromEntries(allowedThemes(config).map((theme) => [theme.id, theme.kind])),
    defaults: {
      mode: config.defaultMode,
      light: config.defaultLight,
      dark: config.defaultDark,
    },
  }).replace(/</g, "\\u003c");
  return `(function () {
  var config = ${json};
  try {
    var read = function (key) {
      try {
        return window.localStorage.getItem(key);
      } catch (e) {
        return null;
      }
    };
    var stored = read(config.keys.mode);
    var mode = config.modes.indexOf(stored) === -1 ? config.defaults.mode : stored;
    var storedLight = read(config.keys.light);
    var storedDark = read(config.keys.dark);
    var light = config.kinds[storedLight] === "light" ? storedLight : config.defaults.light;
    var dark = config.kinds[storedDark] === "dark" ? storedDark : config.defaults.dark;
    var osDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var kind = mode === "system" ? (osDark ? "dark" : "light") : mode;
    var root = document.documentElement;
    root.dataset.theme = kind === "dark" ? dark : light;
    root.classList.toggle("dark", kind === "dark");
  } catch (e) {
    // Without the script the :root tokens (Notion Light) apply.
  }
})();`;
}
