import { findTheme, THEME_MODES, type ThemeId, type ThemeKind, type ThemeMode } from "./themes.ts";

/** The values an app sets for its own theme: where they are stored, and the defaults. */
export interface ThemeConfig {
  readonly storagePrefix: string; // "myapp" → keys "myapp.theme.mode|light|dark"
  readonly defaultMode: ThemeMode;
  readonly defaultLight: ThemeId;
  readonly defaultDark: ThemeId;
}

/** What an app passes in. Only the prefix is required. */
export type ThemeConfigInput = Pick<ThemeConfig, "storagePrefix"> &
  Partial<Omit<ThemeConfig, "storagePrefix">>;

const STORAGE_PREFIX = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;

/** Fills the defaults and checks the values. Throws an Error that names the bad value. */
export function resolveThemeConfig(input: ThemeConfigInput): ThemeConfig {
  const { storagePrefix } = input;
  if (!STORAGE_PREFIX.test(storagePrefix)) {
    throw new Error(`Invalid theme storagePrefix: "${storagePrefix}"`);
  }

  const defaultMode = input.defaultMode ?? "system";
  if (!(THEME_MODES as readonly string[]).includes(defaultMode)) {
    throw new Error(`Invalid theme defaultMode: "${defaultMode}"`);
  }

  const defaultLight = input.defaultLight ?? "notion-light";
  assertKind(defaultLight, "light", "defaultLight");

  const defaultDark = input.defaultDark ?? "notion-dark";
  assertKind(defaultDark, "dark", "defaultDark");

  return { storagePrefix, defaultMode, defaultLight, defaultDark };
}

function assertKind(id: string, kind: ThemeKind, field: string): void {
  if (findTheme(id)?.kind !== kind) {
    throw new Error(`Invalid theme ${field}: "${id}" is not a ${kind} theme`);
  }
}

/** The localStorage keys for the three stored values. */
export function storageKeys(config: ThemeConfig): {
  readonly mode: string;
  readonly light: string;
  readonly dark: string;
} {
  const prefix = `${config.storagePrefix}.theme`;
  return { mode: `${prefix}.mode`, light: `${prefix}.light`, dark: `${prefix}.dark` };
}
