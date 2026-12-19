## Why

`@shadowsongs-hub/ui/theme` always offers all 17 themes. Some apps want a short, curated list. Others want
only one light and one dark theme. Today an app cannot limit the list. A stored theme from an earlier
release also stays in use even when the app no longer wants to offer it.

## What Changes

- `ThemeConfigInput` and `ThemeConfig` gain an optional `themes` allowlist of theme ids.
- `resolveThemeConfig` checks the list. It must name only known themes, with no repeats. It must hold at
  least one light and one dark theme. An explicit `defaultLight` or `defaultDark` must be in the list.
  An omitted default becomes Notion Light or Notion Dark when the list allows it, else the first allowed
  theme of that kind.
- A stored light or dark id outside the list falls back to the default. This holds in `stateFromStorage`,
  in the inline init script, and in `ThemeProvider`.
- `ThemeProvider.select` ignores an id outside the list.
- `ThemeMenu` lists only the allowed themes. With exactly one light and one dark theme allowed, it hides
  the theme list and the footer line, and shows only the mode control.
- `listedThemes` and `selectTheme` take an optional config, so callers can apply the list.
- Omitted `themes` behaves exactly as 0.1.0. No breaking change.
- The README shows three examples: all themes, a curated subset, and light/dark only.

## Impact

- Code: `packages/ui/src/lib/config.ts`, `lib/state.ts`, `lib/init-script.ts`,
  `components/ThemeProvider.tsx`, `components/ThemeMenu.tsx`.
- Tests: the matching `*.test.ts(x)` files, and one new Chromium test for the light/dark-only menu.
- Docs: `packages/ui/README.md`.
- Public API: additive only (one optional config field, two optional function parameters). A `feat(ui)`
  commit releases a minor version of `@shadowsongs-hub/ui` through release-please.
- No other package and no other repository changes.
