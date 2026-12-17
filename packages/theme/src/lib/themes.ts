/**
 * The theme list. Pure: no DOM and no storage access.
 * The CSS blocks in `theme.css` follow this order, so add a theme in both places.
 */

export const THEME_MODES = ["light", "dark", "system"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export type ThemeKind = "light" | "dark";

/** Table order: the light themes, then the dark ones. */
export const THEMES = [
  { id: "notion-light", name: "Notion Light", kind: "light" },
  { id: "obsidian-light", name: "Obsidian Light", kind: "light" },
  { id: "solarized-light", name: "Solarized Light", kind: "light" },
  { id: "catppuccin-latte", name: "Catppuccin Latte", kind: "light" },
  { id: "gruvbox-light", name: "Gruvbox Light", kind: "light" },
  { id: "rose-pine-dawn", name: "Rosé Pine Dawn", kind: "light" },
  { id: "notion-dark", name: "Notion Dark", kind: "dark" },
  { id: "obsidian-dark", name: "Obsidian Dark", kind: "dark" },
  { id: "solarized-dark", name: "Solarized Dark", kind: "dark" },
  { id: "catppuccin-frappe", name: "Catppuccin Frappé", kind: "dark" },
  { id: "catppuccin-macchiato", name: "Catppuccin Macchiato", kind: "dark" },
  { id: "catppuccin-mocha", name: "Catppuccin Mocha", kind: "dark" },
  { id: "gruvbox-dark", name: "Gruvbox Dark", kind: "dark" },
  { id: "rose-pine", name: "Rosé Pine", kind: "dark" },
  { id: "nord", name: "Nord", kind: "dark" },
  { id: "dracula", name: "Dracula", kind: "dark" },
  { id: "tokyo-night", name: "Tokyo Night", kind: "dark" },
] as const satisfies readonly {
  readonly id: string;
  readonly name: string;
  readonly kind: ThemeKind;
}[];

export type ThemeEntry = (typeof THEMES)[number];
export type ThemeId = ThemeEntry["id"];

/** The theme with this id, or undefined for an unknown or missing id. */
export function findTheme(id: string | null | undefined): ThemeEntry | undefined {
  return THEMES.find((theme) => theme.id === id);
}

/** Whether the theme is a dark one. Unknown ids are not dark. */
export function isDarkTheme(id: string | null | undefined): boolean {
  return findTheme(id)?.kind === "dark";
}
