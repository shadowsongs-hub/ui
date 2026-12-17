# @shadowsongs-hub/feedback

A header button that opens a report-a-problem dialog: the user writes what went wrong and can add
screenshots by pasting, dropping or picking an image. The package sends nothing itself. The app's
`send` function posts the payload to its own endpoint. The package is published to npmjs.org, like
`@shadowsongs-hub/chat`.

## Install

Add the package with the React peers:

```bash
pnpm add @shadowsongs-hub/feedback react react-dom
```

The package ships its own `Button`, `Dialog`, `Textarea` and `Tooltip`, so an app installs it with
`pnpm add` alone.

## Stylesheet

The button and dialog use the theme tokens (`bg-background`, `text-success` and the rest). The app
imports the theme stylesheet from [`@shadowsongs-hub/theme`](../theme/README.md), and adds a
`@source` line so Tailwind scans the feedback `dist/` for class names:

```css
/* src/index.css */
@import "tailwindcss";
@import "@shadowsongs-hub/theme/theme.css";
@source "../node_modules/@shadowsongs-hub/feedback/dist";
```

The success line uses `text-success`, which exists only when the app imports
`@shadowsongs-hub/theme/theme.css`. The package does not depend on the theme package, so install it
too. The `@source` path is relative to the CSS file. In a Next.js app with `src/app/globals.css`, use
`../../node_modules/...`.

## Usage

```tsx
import { FeedbackButton, type FeedbackSend } from "@shadowsongs-hub/feedback";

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

## FeedbackButton props

| Prop | Type | Default | What |
|---|---|
| `send` | `FeedbackSend` | required | Posts the payload. Resolves `{ ok: true }` or `{ ok: false, status }`; rejects on a network failure. |
| `context` | `() => Record<string, string>` | none | Extra fields for the payload. They are spread last, so they win over the built-in fields. |
| `maxScreenshots` | `number` | `1` | How many screenshots one report can hold. At 1, a new screenshot replaces the old one. Above 1, each paste, drop or pick adds one up to the maximum, and each has its own Remove. |

## Payload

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

## Optional features

Each feature is off by default. An app turns on only what it asks for.

| Feature | Turn it on |
|---|---|
| Several screenshots per report | `<FeedbackButton maxScreenshots={5} />`. The payload also carries `screenshots`, so the app's endpoint must accept it. |
