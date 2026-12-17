# AGENTS.md — ui

Guidance for AI coding agents and human contributors working in this repo. It is self-contained: nothing
here depends on a tool or a private rule set.

## What this repo is

Four React UI packages for agent chat apps, published to npmjs.org under the `@shadowsongs-hub` scope:

| Package | Path | Version rule |
|---|---|---|
| `@shadowsongs-hub/chat` | `packages/chat` | Released together with chat-contract |
| `@shadowsongs-hub/chat-contract` | `packages/chat-contract` | Released together with chat |
| `@shadowsongs-hub/theme` | `packages/theme` | Its own version |
| `@shadowsongs-hub/feedback` | `packages/feedback` | Its own version |

The README files are the consumer documents. `docs/chat-package.md` describes the release flow.

## Layout

- `packages/*/src`: package source. Tests sit next to the code they test.
- `packages/chat-contract/chat-turn.openapi.json`: the chat turn contract schema.
- `scripts/`: build, pack, release-plan, version check and smoke scripts. They run with `tsx`.
- `smoke/`: Vite, Next.js and Docker fixtures that install the packed packages.
- `playground/`: a local demo app. `pnpm playground` serves it.
- `.github/workflows/`: CI, release-please and release.

## Dev commands

```bash
pnpm install --frozen-lockfile
pnpm lint            # eslint, then the version check
pnpm typecheck
pnpm test            # vitest, including browser-mode layout tests in Chromium
pnpm -r build        # builds each package into its dist/
pnpm build           # packs the packages and checks the playground build
pnpm smoke:next      # packs the packages and installs them into a fresh Next.js app
pnpm conformance --url <base-url>   # runs the chat turn contract suite against a backend
```

Browser tests need Chromium. Install it with `pnpm exec playwright install --with-deps chromium`.

## Package rules

- Each package has `"files"` that include `LICENSE` and `README.md`. The `LICENSE` file in each package is
  a copy of the root `LICENSE`. Keep the copies identical.
- No package depends on another with a `workspace:` range. Each package installs from npm on its own.
- chat and chat-contract share one version. `scripts/check-versions.ts` enforces it. Change both together.
- Do not change a package version by hand. release-please sets it from Conventional Commits.
- Do not change a package's runtime API without a test that covers the change.
- Keep every `publishConfig` on `https://registry.npmjs.org` with `"access": "public"`.

## Commits and pull requests

- Use Conventional Commits: `feat`, `fix`, `docs`, `test`, `ci`, `chore`, `refactor`. Use a scope when it helps,
  such as `feat(chat): ...`.
- A `feat` or `fix` that changes a package directory opens a release pull request through release-please.
- Commits outside the four package directories release nothing.
- Add a `Release-As: x.y.z` footer to force a version.
- A pull request needs lint, typecheck, tests and the builds to pass. CI runs them on `ubuntu-latest`.
- Keep changes to the scope of the request. Do not add unrelated cleanup to the same change.

## Publishing

`release.yml` publishes to npmjs.org only when the repository variable `NPM_PUBLISH_ENABLED` is `true`. While
the variable is not `true`, the release run prints a notice and publishes nothing.

The publish job uses npm Trusted Publishing (OIDC). No npm token is stored in the repo or in CI. A
published version cannot be replaced, so fix a broken release with a new patch version.

## Tests

- Test behaviour through the public result, not through internal calls or file text.
- Extend an existing test before adding a new one. A new test function needs a behaviour that no existing test
  fails on.
- See a new test fail before the change that makes it pass.

## Security and secrets

- Never commit a token, a password or a private host name. Use environment variables and CI secrets.
- Do not put a machine address or a private URL in a doc, a test fixture or a comment.
