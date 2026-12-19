# @shadowsongs-hub/ui

UI pieces for React apps, in one package with subpath exports:

| Import | What it exports |
|---|---|
| `@shadowsongs-hub/ui` | Everything from `./theme` and `./feedback`. |
| `@shadowsongs-hub/ui/theme` | The theme picker and the theme tokens: 17 themes, Light, Dark and System modes. The choice is stored in `localStorage` under a prefix the app sets. |
| `@shadowsongs-hub/ui/theme.css` | The stylesheet with the theme tokens and the Tailwind mappings. |
| `@shadowsongs-hub/ui/feedback` | A feedback button and dialog with text and image attachments, sent through a host-supplied send function. |
| `@shadowsongs-hub/ui/package.json` | The package manifest. |

The package is published to npmjs.org, like `@shadowsongs-hub/chat`.

## Install

Add the package with the React peers:

```bash
pnpm add @shadowsongs-hub/ui react react-dom
```

The package ships its own `Button`, `Popover`, `Dialog`, `Textarea` and `Tooltip`, so an app
installs it with `pnpm add` alone.

## Stylesheet

Import the stylesheet after Tailwind. It carries the tokens for every theme and the Tailwind
mappings (`bg-background`, `text-success`, `rounded-lg` and the rest), so the app needs no `@theme`
block of its own. The feedback button and dialog use the same tokens.

```css
/* src/index.css */
@import "tailwindcss";
@import "@shadowsongs-hub/ui/theme.css";
@source "../node_modules/@shadowsongs-hub/ui/dist";
```

The `@source` line makes Tailwind scan the package's `dist/` for class names. The path is relative
to the CSS file. In a Next.js app with `src/app/globals.css`, use `../../node_modules/...`.

## Theme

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
stored theme does not flash. Import `themeInitScript` and `resolveThemeConfig` from
`@shadowsongs-hub/ui/theme`, or from the package root.

### Vite

```ts
// vite.config.ts
import { resolveThemeConfig, themeInitScript } from "@shadowsongs-hub/ui/theme";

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

`storagePrefix` names the localStorage keys (`myapp.theme.mode|light|dark`). Pick a prefix for your
app. `defaultMode`, `defaultLight` and `defaultDark` are optional and default to System, Notion Light
and Notion Dark.

`themes` is optional. Omit it to offer all 17 themes. Set it to a list of theme ids to offer only those.
The rules:

- Each id must be a known theme, and no id may repeat. The list must hold at least one light and one
  dark theme. Otherwise `resolveThemeConfig` throws.
- The menu lists the offered themes in the built-in order, whatever order the list uses.
- An omitted `defaultLight` or `defaultDark` becomes Notion Light or Notion Dark when the list offers
  it. Otherwise it becomes the first offered theme of that kind. An explicit default must be in the list.
- A stored light or dark theme outside the list falls back to the default. The stored value stays in
  storage until the next save overwrites it.
- With exactly one light and one dark theme offered, the menu shows only the mode control, not the
  theme list.

Three examples:

```ts
// 1. All 17 themes (the same as omitting `themes`).
<ThemeProvider config={{ storagePrefix: "myapp" }}>

// 2. A curated subset. Notion Light and Notion Dark are the defaults, since both are offered.
<ThemeProvider config={{
  storagePrefix: "myapp",
  themes: ["notion-light", "gruvbox-light", "notion-dark", "gruvbox-dark", "nord"],
}}>

// 3. Light and dark only: one theme of each kind, with the mode control and no theme list.
<ThemeProvider config={{
  storagePrefix: "myapp",
  themes: ["gruvbox-light", "gruvbox-dark"],
}}>
```

### ThemeMenu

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

## Feedback

A header button that opens a report-a-problem dialog: the user writes what went wrong and can add
screenshots by pasting, dropping or picking an image. The package sends nothing itself. The app's
`send` function posts the payload to its own endpoint.

The success line in the dialog uses `text-success`, which exists only when the app imports
`@shadowsongs-hub/ui/theme.css`, so the stylesheet above is required.

### Usage

```tsx
import { FeedbackButton, type FeedbackSend } from "@shadowsongs-hub/ui/feedback";

const send: FeedbackSend = async (payload) => {
  const r = await fetch("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return r.ok ? { ok: true } : { ok: false, status: r.status };
};

<FeedbackButton send={send} context={() => ({ app_mode: "console" })} />
```

`send` resolves with `{ ok: true }` or `{ ok: false, status }`, and rejects on a network failure.

### FeedbackButton props

| Prop | Type | Default | What |
|---|---|---|---|
| `send` | `FeedbackSend` | required | Posts the payload. Resolves `{ ok: true }` or `{ ok: false, status }`; rejects on a network failure. |
| `context` | `() => Record<string, string>` | none | Extra fields for the payload. They are spread last, so they win over the built-in fields. |
| `maxScreenshots` | `number` | `1` | How many screenshots one report can hold. At 1, a new screenshot replaces the old one. Above 1, each paste, drop or pick adds one up to the maximum, and each has its own Remove. |

### Payload

`send` receives this object:

```ts
{
  description: string; // trimmed, at least 3 characters
  page_url: string;    // window.location.href
  viewport: string;    // "<width>x<height>"
  screenshot: string;  // "data:image/png;base64,..." or "". With several, the first one.
  screenshots?: string[]; // only with maxScreenshots above 1: every screenshot, in order
  // plus the fields from context
}
```

### Optional features

Each feature is off by default. An app turns on only what it asks for.

| Feature | Turn it on |
|---|---|
| Several screenshots per report | `<FeedbackButton maxScreenshots={5} />`. The payload also carries `screenshots`, so the app's endpoint must accept it. |

## Development

From the repo root, `pnpm --filter @shadowsongs-hub/ui build` writes `dist/` (ESM, `.d.ts` files and
`theme.css`). `pnpm build` packs it and checks the playground's built CSS for all 17 themes.
