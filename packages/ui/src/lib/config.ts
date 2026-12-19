import {
  findTheme,
  THEME_MODES,
  THEMES,
  type ThemeEntry,
  type ThemeId,
  type ThemeKind,
  type ThemeMode,
} from "./themes.ts";

/** The values an app sets for its own theme: where they are stored, and the defaults. */
export interface ThemeConfig {
  readonly storagePrefix: string; // "myapp" → keys "myapp.theme.mode|light|dark"
  readonly defaultMode: ThemeMode;
  readonly defaultLight: ThemeId;
  readonly defaultDark: ThemeId;
  /** The themes the app offers. Omitted: all of them. Set: only these, in table order. */
  readonly themes?: readonly ThemeId[];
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

  const themes = input.themes === undefined ? undefined : resolveThemeList(input.themes);
  const offered = themes ?? THEMES.map((theme) => theme.id);

  const defaultLight = input.defaultLight ?? pickDefault("light", "notion-light", offered);
  assertKind(defaultLight, "light", "defaultLight");
  assertOffered(defaultLight, themes, "defaultLight");

  const defaultDark = input.defaultDark ?? pickDefault("dark", "notion-dark", offered);
  assertKind(defaultDark, "dark", "defaultDark");
  assertOffered(defaultDark, themes, "defaultDark");

  return {
    storagePrefix,
    defaultMode,
    defaultLight,
    defaultDark,
    ...(themes === undefined ? {} : { themes }),
  };
}

/** Checks the `themes` list. Returns its ids in table order, so the menu keeps the table order. */
function resolveThemeList(list: readonly string[]): readonly ThemeId[] {
  const listed = new Set<string>();
  for (const id of list) {
    if (findTheme(id) === undefined) {
      throw new Error(`Invalid theme themes: "${id}" is not a theme`);
    }
    if (listed.has(id)) {
      throw new Error(`Invalid theme themes: "${id}" is listed twice`);
    }
    listed.add(id);
  }
  const ordered = THEMES.filter((theme) => listed.has(theme.id));
  if (!ordered.some((theme) => theme.kind === "light")) {
    throw new Error("Invalid theme themes: no light theme");
  }
  if (!ordered.some((theme) => theme.kind === "dark")) {
    throw new Error("Invalid theme themes: no dark theme");
  }
  return ordered.map((theme) => theme.id);
}

/** The omitted default: the Notion theme when offered, else the first offered theme of the kind. */
function pickDefault(kind: ThemeKind, notion: ThemeId, offered: readonly ThemeId[]): ThemeId {
  if (offered.includes(notion)) return notion;
  const first = THEMES.find((theme) => theme.kind === kind && offered.includes(theme.id));
  return (first as ThemeEntry).id;
}

function assertKind(id: string, kind: ThemeKind, field: string): void {
  if (findTheme(id)?.kind !== kind) {
    throw new Error(`Invalid theme ${field}: "${id}" is not a ${kind} theme`);
  }
}

function assertOffered(id: ThemeId, themes: readonly ThemeId[] | undefined, field: string): void {
  if (themes !== undefined && !themes.includes(id)) {
    throw new Error(`Invalid theme ${field}: "${id}" is not in themes`);
  }
}

/** The themes the app offers: all of them when `themes` is omitted, else the listed ones in table order. */
export function allowedThemes(config: ThemeConfig): readonly ThemeEntry[] {
  const { themes } = config;
  if (themes === undefined) return THEMES;
  return THEMES.filter((theme) => themes.includes(theme.id));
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
