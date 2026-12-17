/**
 * Reads the rule blocks of a stylesheet, for the token tests. Pure: the caller passes the
 * CSS text. It handles flat rules only, which is all the token blocks use.
 */

export type Declarations = Readonly<Record<string, string>>;

/**
 * The custom properties of each flat rule, keyed by its selector text. A selector that
 * appears twice merges its declarations, the later value winning, as the cascade does.
 */
export function parseCustomProperties(css: string): Map<string, Declarations> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = new Map<string, Record<string, string>>();
  for (const match of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // Text after the last `;` belongs to the selector, as an at-rule with no block has no `{`.
    const selector = (match[1].split(";").pop() ?? "").trim();
    const declarations = rules.get(selector) ?? {};
    for (const declaration of match[2].split(";")) {
      const colon = declaration.indexOf(":");
      if (colon < 0) continue;
      const name = declaration.slice(0, colon).trim();
      if (!name.startsWith("--")) continue;
      declarations[name] = declaration.slice(colon + 1).trim();
    }
    rules.set(selector, declarations);
  }
  return rules;
}

/** The theme id in a `[data-theme="<id>"]` selector, or null for any other selector. */
export function themeIdOfSelector(selector: string): string | null {
  const match = /^\[data-theme="([^"]+)"\]$/.exec(selector);
  return match === null ? null : match[1];
}
