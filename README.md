# ui

Shared React UI packages for agent chat apps. They ship as three packages on npmjs.org, installed with
`pnpm add`:

- `@shadowsongs-hub/chat` (the chat thread and the stream adapter),
- `@shadowsongs-hub/chat-contract` (the chat turn contract and its conformance suite),
- `@shadowsongs-hub/ui` (the theme picker and its tokens, and the report-a-problem button and dialog).

```bash
pnpm add @shadowsongs-hub/chat
```

See [packages/chat/README.md](packages/chat/README.md), [packages/ui/README.md](packages/ui/README.md)
and [docs/chat-package.md](docs/chat-package.md).

The chat backend SDK for Python is [chat-engine-py](https://github.com/shadowsongs-hub/chat-engine-py).

## Packages

| Package | What |
|---|---|
| `@shadowsongs-hub/chat` | Agent chat thread, markdown replies, tool lines and the NDJSON stream adapter |
| `@shadowsongs-hub/chat-contract` | Chat turn contract schema, conformance runner and the `chat-conformance` command |
| `@shadowsongs-hub/ui` | Theme picker, 17 themes, light / dark / system mode, and the theme tokens as `theme.css`; report-a-problem button and dialog with optional screenshots, sent through the app's own `send` |

## chat

The chat is the package `@shadowsongs-hub/chat`. The install, the thread, the optional features, the display
adjustments and the chat turn contract are in [packages/chat/README.md](packages/chat/README.md).

## ui

The package `@shadowsongs-hub/ui` has the theme picker (`@shadowsongs-hub/ui/theme`) and a feedback
button (`@shadowsongs-hub/ui/feedback`). The feedback button is a header button that opens a dialog. The
user writes what went wrong and can add screenshots. It sends nothing itself: the app's `send` function
posts the payload to its own endpoint. The install, the stylesheet, the theme, the feedback props and the
payload are in [packages/ui/README.md](packages/ui/README.md).

## Development

```bash
pnpm install
pnpm playground        # installs the packed chat and ui into a blank Vite app and serves it
```

The chat packages are in `packages/`: `chat` (`@shadowsongs-hub/chat`) and `chat-contract`
(`@shadowsongs-hub/chat-contract`). They share one version. The ui package (`packages/ui`,
`@shadowsongs-hub/ui`) is versioned on its own. `pnpm -r build` builds all three.

The chat turn contract (routes, events, error shape) and its conformance suite are in
[packages/chat-contract/README.md](packages/chat-contract/README.md).

`pnpm build` runs the playground check: it packs the chat and ui packages, installs them into
a blank app, runs its tests and build, and checks the built CSS for all 17 themes.
`pnpm smoke:next` packs all three workspace packages and installs chat and ui into a fresh
Next.js app and builds it.

For how the repo is laid out and how contributors work in it, see [AGENTS.md](AGENTS.md).

## Releases

Versions come from Conventional Commits, and release-please opens the release pull requests. Publishing to
npmjs.org is gated; see [docs/chat-package.md](docs/chat-package.md#releasing).

## CI

`CI` runs on GitHub-hosted runners (`ubuntu-latest`). It runs lint, typecheck, tests, the builds and the
Next.js smoke install on every pull request.

## License

MIT. See [LICENSE](LICENSE).

## Contributing

Open an issue or a pull request. The code owner is listed in [.github/CODEOWNERS](.github/CODEOWNERS).
Use a Conventional Commit title for pull requests.
