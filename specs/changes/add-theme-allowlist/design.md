## Context

Recon at `origin/main @ 60fc339`.

- `packages/ui/src/lib/themes.ts:12-34` holds the 17 themes, 6 light then 11 dark. `findTheme` looks one up.
- `packages/ui/src/lib/config.ts:4-36` defines `ThemeConfig` (`storagePrefix`, `defaultMode`,
  `defaultLight`, `defaultDark`). `resolveThemeConfig` fills defaults and throws
  `Invalid theme <field>: "<value>" ...` for a bad value (`config.ts:21,26,40`).
- `packages/ui/src/lib/state.ts:32-47` parses a stored light or dark id. It accepts any known id of the
  right kind. `selectTheme` (`state.ts:77-83`) and `listedThemes` (`state.ts:86-88`) take no config.
- `packages/ui/src/lib/init-script.ts:12-21` embeds a JSON object in the inline `<head>` script. Its
  `kinds` map (id to kind) is the only list the script checks a stored id against (`init-script.ts:36-37`).
- `packages/ui/src/components/ThemeProvider.tsx:98` reads storage through `stateFromStorage`, and
  `:154` selects through `selectTheme`.
- `packages/ui/src/components/ThemeMenu.tsx:65-78` builds its rows from `listedThemes(state.mode)`.
  `:176-224` renders the `Themes` listbox. `:226-228` renders the footer line `Light: … · Dark: …`.
- The package is `@shadowsongs-hub/ui@0.1.0`. `theme.ts` re-exports every `lib/` module, so the types and
  functions above are public API.
- Tests: `config.test.ts`, `state.test.ts`, `init-script.test.ts`, `ThemeProvider.test.tsx` and
  `ThemeMenu.test.tsx` run in the `unit` vitest project (jsdom). `vitest.config.ts` runs
  `**/*.browser.test.tsx` in Chromium (the `browser` project). `pnpm test` runs both.

## Goals / Non-Goals

**Goals:**

- An optional `themes` allowlist: all 17 themes (omitted), a curated subset, or one light and one dark.
- Checked config, with errors in the existing `resolveThemeConfig` style.
- A stored id outside the list falls back to the default in state, the init script and the provider.
- The menu offers only allowed themes, and hides the theme list in light/dark-only mode.
- Omitted `themes` behaves exactly as 0.1.0, including the resolved config object.

**Non-Goals:**

- New themes, renamed themes, or changes to `theme.css`.
- Limiting the modes (Light, Dark, System stay).
- Rewriting stored values. A disallowed stored id is ignored on read and overwritten on the next save.
- Changes to `@shadowsongs-hub/chat` or `chat-contract`.

## Decisions

### D1 [planner-decided, H3] The config field is `themes`, optional on both input and resolved config

`ThemeConfig` gains `readonly themes?: readonly ThemeId[]`. `ThemeConfigInput` picks it up through its
existing `Partial<Omit<ThemeConfig, "storagePrefix">>`. `resolveThemeConfig` sets `themes` only when the
input gives it, so `resolveThemeConfig({ storagePrefix: "docs" })` still equals the 0.1.0 object
(`config.test.ts` "defaults to System with the Notion themes" stays unchanged). A new exported helper
`allowedThemes(config): readonly ThemeEntry[]` returns `THEMES` when `themes` is absent, else the allowed
entries in `THEMES` table order. Every reader goes through it.

Rejected:
- A required `themes` on the resolved `ThemeConfig`, always filled with all 17. It changes the resolved
  object for apps that omit the field, and breaks any app that builds a `ThemeConfig` literal by hand.
- The name `allowedThemes` for the field. The ticket asks for a `themes` allowlist, and the field sits beside
  `defaultLight` and `defaultDark`. The helper takes the longer name instead.
- A `lightDarkOnly: true` flag. One field covers all three cases. Light/dark-only is a list with one theme
  of each kind.

### D2 [planner-decided, H3] Validation rules and messages

When `themes` is given, `resolveThemeConfig` throws on, in this order:
1. an id that is not a theme: `Invalid theme themes: "<id>" is not a theme`;
2. a repeated id: `Invalid theme themes: "<id>" is listed twice`;
3. no light theme, or no dark theme: `Invalid theme themes: no light theme` (or `no dark theme`). An empty
   list fails here;
4. an explicit `defaultLight` or `defaultDark` outside the list:
   `Invalid theme defaultLight: "<id>" is not in themes`.

The existing kind check on `defaultLight` and `defaultDark` runs first, as today. The resolved `themes` is
stored in `THEMES` table order, not the input order, so the menu order stays the table order.

An omitted default becomes Notion Light (Notion Dark) when the list allows it. Otherwise it becomes the
first allowed theme of that kind, in table order. This reads the triage rule "the list contains the
defaults" against the resolved defaults. So `themes: ["gruvbox-light", "gruvbox-dark"]` works without
naming defaults.

Rejected:
- Throw when an omitted default (Notion) is outside the list. Every subset without Notion would then have
  to repeat its defaults, for no safety gain.
- Drop unknown ids silently. A typo would hide a theme with no signal. The existing config throws on bad
  values (`config.ts:21,26,40`), so this follows it.

### D3 [planner-decided, H3] State: parse against the list, optional config on `selectTheme` and `listedThemes`

`parseThemeOfKind` (`state.ts:32-39`) also requires the id to be in `allowedThemes(config)`.
`parseLightTheme`, `parseDarkTheme` and `stateFromStorage` already take the config, so their signatures stay.

`selectTheme(state, id, config?)` returns the state unchanged for an id outside the list when a config is
given. `listedThemes(mode, config?)` filters to the list when a config is given. Both parameters are
optional, so 0.1.0 callers keep working and get the same result.

Rejected: new functions beside the old ones. Two names for one rule would drift.

### D4 [planner-decided, H3] Init script: embed only allowed ids in `kinds`

`themeInitScript` builds `kinds` from `allowedThemes(config)` instead of `THEMES`. The script body already
treats an id missing from `kinds` as unknown and falls back to the default (`init-script.ts:36-37`). So the
script text does not change. Only the embedded JSON shrinks. With `themes` omitted the JSON is byte-identical
to 0.1.0.

Rejected: a separate `allowed` array in the JSON and an extra check in the script body. It adds script code
for a rule `kinds` already expresses.

### D5 [planner-decided, H3] Provider: guard `select`, and reuse the state parsers

`ThemeProvider` passes its resolved config to `selectTheme`, so `select(id)` ignores an id outside the list.
Reading storage already goes through `stateFromStorage` (D3). `preview(id)` stays unguarded: the menu only
previews listed rows, and an app that calls `preview` directly asks for that theme on purpose.

### D6 [planner-decided, H3] Menu in light/dark-only mode

`ThemeMenu` takes its rows from `listedThemes(state.mode, config)`. When `allowedThemes(config)` holds exactly
one light and one dark theme, the menu renders only the `Mode` label and the mode control. It does not render
the `Themes` listbox or the footer line. Both carry no choice there: each kind has one theme, and the mode
control already picks between them. The elements are not rendered at all, rather than hidden, so assistive
technology meets no empty listbox. System mode keeps its meaning: it follows the OS between the one light and
the one dark theme. Up and Down already do nothing when there are no rows (`keyboard.ts` `stepIndex` returns
-1 for a count of 0, and `ThemeMenu.tsx:93` returns early).

In every other subset the menu keeps its full layout with fewer rows. A subset with one light and several dark
themes keeps the list: in Light mode the list shows one row, which is the existing single-group layout.

Rejected:
- Keep the footer line in light/dark-only mode. It would repeat the two fixed theme names under the mode
  control, a new layout with no action.
- Hide the menu entirely. The user still needs the mode control.

Browser-behaviour check: `modern-web-guidance` was searched for listbox guidance ("accessible listbox
options"). No guide covers removing an empty listbox, so D6 rests on the reasoning above.

### D7 [planner-decided, H3] Tests: extend existing unit tests, add one Chromium test

The ticket asks for unit and browser tests. Unit coverage extends the five existing test files (TCs in
`tasks.md`). One new file `ThemeMenu.browser.test.tsx` renders the light/dark-only menu in Chromium with the
real `theme.css` and Tailwind classes and checks the open popover holds the mode radios, no listbox, and no
footer line, and that picking Dark paints the allowed dark theme's `--background` on `<html>`. jsdom has no
CSS, so only the browser shows the painted token. No integration test is needed.

## Visual Delta

Small-change bypass, so no board is required. The change adds no element, no layout and no new state of an
existing element. Subset mode reuses the existing row pattern with fewer rows. Light/dark-only mode removes two
existing regions (listbox, footer) and leaves the existing `Mode` label and mode radio group unchanged.

- (a) Surface elevation: unchanged. The menu stays on `PopoverContent` (`--popover`). Nothing is flattened.
- (b) Primitives and control heights: unchanged. The mode control is the existing `Button` radio group
  (`ThemeMenu.tsx:147-172`). No new primitive.
- (c) Legacy visuals to remove: none. In light/dark-only mode only the listbox and the `border-t` footer are
  not rendered.

Render recipe: `pnpm playground` serves `playground/`, which renders `<ThemeMenu />` with the default config
(`playground/src/App.tsx:1194`). It confirms the default menu is unchanged. The light/dark-only state is not
configured there. The Chromium test (D7) renders it, and its screenshot is the evidence for that state.

## Reuse

Searched `origin/main` for `allowed`, `themes:`, `listedThemes`, `selectTheme`, `findTheme`, `kinds`, `subset`.

- `findTheme`, `THEMES` (`themes.ts`): used as-is.
- `resolveThemeConfig`, `assertKind` (`config.ts`): extended with the list checks; error style reused.
- `parseThemeOfKind`, `selectTheme`, `listedThemes` (`state.ts`): extended (D3).
- `themeInitScript` (`init-script.ts`): extended; script body reused (D4).
- `ThemeProvider`, `ThemeMenu`: extended. No sibling view duplicates the menu's list; the playground only
  mounts `<ThemeMenu />`.
- `@shadowsongs-hub/chat` has no theme list (`git grep -n "THEMES\|listedThemes" origin/main -- packages/chat`
  finds nothing).

## Risks / Trade-offs

- **R1** A user's stored theme falls outside a new list, so the app shows the default on next load ->
  intended (ticket). The stored key is left as is and overwritten on the next save; the README says so.
- **R2** A long-lived page with an older init script and a newer provider disagree on the list -> both read the
  same resolved config in one build; a mismatch needs two builds on one page, which is out of scope.
- **R3** The ThemeMenu test file grows -> add cases to existing `describe` blocks; one new browser file only.

## Migration Plan

None. Additive release. Omitted `themes` keeps 0.1.0 behaviour.
