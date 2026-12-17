# @shadowsongs-hub/theme

The theme picker and the theme tokens: 17 themes, Light, Dark and System modes. The choice is
stored in `localStorage` under a prefix the app sets. The package is published to npmjs.org, like
`@shadowsongs-hub/chat`.

## Install

Add the package with the React peers:

```bash
pnpm add @shadowsongs-hub/theme react react-dom
```

The package ships its own `Button` and `Popover`, so an app installs it with `pnpm add` alone.

## Stylesheet

Import the stylesheet after Tailwind. It carries the tokens for every theme and the Tailwind
mappings (`bg-background`, `text-success`, `rounded-lg` and the rest), so the app needs no `@theme`
block of its own.

```css
/* src/index.css */
@import "tailwindcss";
@import "@shadowsongs-hub/theme/theme.css";
@source "../node_modules/@shadowsongs-hub/theme/dist";
```

The `@source` line makes Tailwind scan the package's `dist/` for class names. The path is relative
to the CSS file. In a Next.js app with `src/app/globals.css`, use `../../node_modules/...`.

## Wire it into the app

```tsx
// theme.ts: one config, shared by the init script and the provider
export const themeConfig = { storagePrefix: "myapp" };

// <head>, before any stylesheet or script. Next: dangerouslySetInnerHTML.
// Vite: a transformIndexHtml plugin that injects the same string.
<script dangerouslySetInnerHTML={{ __html: themeInitScript(resolveThemeConfig(themeConfig)) }} />

<ThemeProvider config={themeConfig}>
  <ThemeMenu />
</ThemeProvider>
```

The init script sets the `data-theme` attribute and the `dark` class before the first paint, so a
stored theme does not flash. `themeInitScript` and `resolveThemeConfig` come from the package root.

### Vite

```ts
// vite.config.ts
import { resolveThemeConfig, themeInitScript } from "@shadowsongs-hub/theme";

function themeInit(): Plugin {
  const script = themeInitScript(resolveThemeConfig({ storagePrefix: "myapp" }));
  return {
    name: "theme-init",
    transformIndexHtml: () => [{ tag: "script", children: script, injectTo: "head-prepend" }],
  };
}
```

### Next.js

Render the script in the root layout's `<head>` with `dangerouslySetInnerHTML`, as in the example
above. `themeInitScript` is safe to import from a server component.

### ThemeProvider config

`storagePrefix` names the localStorage keys (`myapp.theme.mode|light|dark`). Pick a prefix for your app.
`defaultMode`, `defaultLight` and `defaultDark` are
optional and default to System, Notion Light and Notion Dark.

## ThemeMenu

`ThemeMenu` takes optional props. With none given it renders the default icon button and the
mode radio group.

| Prop | What |
|---|---|
| `trigger` | Replaces the icon button. It must forward a ref, for example a `Button`. |
| `align` | Where the menu opens along the trigger: `start`, `center` or `end`. Defaults to `end`. |
| `side` | Which side of the trigger the menu opens on. |
| `renderModeSwitch` | Replaces the mode radio group. It gets `value`, `onValueChange`, `modes` and `labels`. |

```tsx
<ThemeMenu
  trigger={<Button variant="ghost">Theme</Button>}
  align="start"
  side="top"
  renderModeSwitch={({ value, onValueChange, modes, labels }) => (
    <div data-segmented-switch="">
      {modes.map((mode) => (
        <button key={mode} aria-pressed={value === mode} onClick={() => onValueChange(mode)}>
          {labels[mode]}
        </button>
      ))}
    </div>
  )}
/>
```

## Development

From the repo root, `pnpm --filter @shadowsongs-hub/theme build` writes `dist/` (ESM, `.d.ts` and
`theme.css`). `pnpm build` packs it and checks the playground's built CSS for all 17 themes.
