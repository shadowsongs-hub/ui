# ui

Shared React UI packages for agent chat apps. They ship as four packages on npmjs.org, installed with
`pnpm add`:

- `@shadowsongs-hub/chat` (the chat thread and the stream adapter),
- `@shadowsongs-hub/chat-contract` (the chat turn contract and its conformance suite),
- `@shadowsongs-hub/theme` (the theme picker and its tokens),
- `@shadowsongs-hub/feedback` (the report-a-problem button and dialog).

```bash
pnpm add @shadowsongs-hub/chat
```

See [packages/chat/README.md](packages/chat/README.md), [packages/theme/README.md](packages/theme/README.md),
[packages/feedback/README.md](packages/feedback/README.md) and [docs/chat-package.md](docs/chat-package.md).

The chat backend SDK for Python is [chat-engine-py](https://github.com/shadowsongs-hub/chat-engine-py).

## Packages

| Package | What |
|---|---|
| `@shadowsongs-hub/chat` | Agent chat thread, markdown replies, tool lines and the NDJSON stream adapter |
| `@shadowsongs-hub/chat-contract` | Chat turn contract schema, conformance runner and the `chat-conformance` command |
| `@shadowsongs-hub/theme` | Theme picker, 17 themes, light / dark / system mode, and the theme tokens as `theme.css` |
| `@shadowsongs-hub/feedback` | Report-a-problem button and dialog with optional screenshots, sent through the app's own `send` |

## chat

The chat is the package `@shadowsongs-hub/chat`. The install, the thread, the optional features, the display
adjustments and the chat turn contract are in [packages/chat/README.md](packages/chat/README.md).

## feedback

The package `@shadowsongs-hub/feedback` is a header button that opens a dialog. The user writes what went
wrong and can add screenshots. The package sends nothing itself: the app's `send` function posts the
payload to its own endpoint. The install, the stylesheet, the props and the payload are in
[packages/feedback/README.md](packages/feedback/README.md).

## Development

```bash
pnpm install
pnpm playground        # installs the packed chat, theme and feedback into a blank Vite app and serves it
```

The chat packages are in `packages/`: `chat` (`@shadowsongs-hub/chat`) and `chat-contract`
(`@shadowsongs-hub/chat-contract`). They share one version. The theme package (`packages/theme`,
`@shadowsongs-hub/theme`) and the feedback package (`packages/feedback`, `@shadowsongs-hub/feedback`) are
versioned on their own. `pnpm -r build` builds all four.

The chat turn contract (routes, events, error shape) and its conformance suite are in
[packages/chat-contract/README.md](packages/chat-contract/README.md).

`pnpm build` runs the playground check: it packs the chat, theme and feedback packages, installs them into
a blank app, runs its tests and build, and checks the built CSS for all 17 themes.
`pnpm smoke:next` packs all four workspace packages and installs chat, theme and feedback into a fresh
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
