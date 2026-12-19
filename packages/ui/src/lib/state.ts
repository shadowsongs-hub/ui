import { allowedThemes, storageKeys, type ThemeConfig } from "./config.ts";
import {
  THEMES,
  THEME_MODES,
  type ThemeEntry,
  type ThemeId,
  type ThemeKind,
  type ThemeMode,
} from "./themes.ts";

/** The three stored values: the mode, and the preferred theme for each kind. */
export interface ThemeState {
  readonly mode: ThemeMode;
  readonly light: ThemeId;
  readonly dark: ThemeId;
}

/** The state an app starts with, before anything is stored. */
export function defaultState(config: ThemeConfig): ThemeState {
  return { mode: config.defaultMode, light: config.defaultLight, dark: config.defaultDark };
}

/** A stored mode, or the default when the value is missing or unknown. */
export function parseMode(raw: string | null | undefined, config: ThemeConfig): ThemeMode {
  return (THEME_MODES as readonly string[]).includes(raw ?? "")
    ? (raw as ThemeMode)
    : config.defaultMode;
}

/**
 * A stored theme of the given kind that the app offers, or the fallback when it is missing,
 * unknown, the wrong kind or outside `config.themes`.
 */
function parseThemeOfKind(
  raw: string | null | undefined,
  kind: ThemeKind,
  config: ThemeConfig,
  fallback: ThemeId,
): ThemeId {
  const theme = allowedThemes(config).find((entry) => entry.id === raw);
  return theme !== undefined && theme.kind === kind ? theme.id : fallback;
}

export function parseLightTheme(raw: string | null | undefined, config: ThemeConfig): ThemeId {
  return parseThemeOfKind(raw, "light", config, config.defaultLight);
}

export function parseDarkTheme(raw: string | null | undefined, config: ThemeConfig): ThemeId {
  return parseThemeOfKind(raw, "dark", config, config.defaultDark);
}

/** Reads the three stored values through `read`, which returns null for a missing key. */
export function stateFromStorage(
  read: (key: string) => string | null,
  config: ThemeConfig,
): ThemeState {
  const keys = storageKeys(config);
  return {
    mode: parseMode(read(keys.mode), config),
    light: parseLightTheme(read(keys.light), config),
    dark: parseDarkTheme(read(keys.dark), config),
  };
}

/** The kind of theme the page shows. System follows the OS setting. */
export function resolveKind(mode: ThemeMode, osDark: boolean): ThemeKind {
  if (mode === "system") return osDark ? "dark" : "light";
  return mode;
}

/** The theme the page shows for this state and OS setting. */
export function resolveTheme(state: ThemeState, osDark: boolean): ThemeId {
  return resolveKind(state.mode, osDark) === "dark" ? state.dark : state.light;
}

/**
 * Selects a theme. It sets the preference of the theme's kind. Light and Dark modes also
 * switch to that kind. System keeps System. An unknown id returns the state unchanged. With
 * `config`, an id outside `config.themes` returns the state unchanged too.
 */
export function selectTheme(state: ThemeState, id: string, config?: ThemeConfig): ThemeState {
  const pool: readonly ThemeEntry[] = config === undefined ? THEMES : allowedThemes(config);
  const theme = pool.find((entry) => entry.id === id);
  if (theme === undefined) return state;
  const next =
    theme.kind === "light" ? { ...state, light: theme.id } : { ...state, dark: theme.id };
  return state.mode === "system" ? next : { ...next, mode: theme.kind };
}

/**
 * The themes the menu lists for a mode. System lists both kinds, light first. With `config`,
 * only the themes the app offers.
 */
export function listedThemes(mode: ThemeMode, config?: ThemeConfig): readonly ThemeEntry[] {
  const pool: readonly ThemeEntry[] = config === undefined ? THEMES : allowedThemes(config);
  return mode === "system" ? pool : pool.filter((theme) => theme.kind === mode);
}
