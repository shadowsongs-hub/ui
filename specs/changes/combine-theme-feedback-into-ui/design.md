## Context

Facts below were read on `origin/main` @ `b588efa` on 2026-12-17, unless another source is named.

- `packages/theme` (`@shadowsongs-hub/theme` 0.1.0) and `packages/feedback`
  (`@shadowsongs-hub/feedback` 0.1.0) have the same `dependencies` (`class-variance-authority`,
  `cn`, `lucide-react`, `radix-ui`), the same peers (`react`, `react-dom` `^19`), and byte-identical
  `tsconfig.build.json` and `LICENSE` files.
- Both have the same source layout: `src/lib/`, `src/components/`, private primitives in `src/ui/`,
  and `src/index.ts`. Every relative import inside them is `../ui/<name>.tsx`, `../lib/<name>.ts` or
  `./lib/...` from the index. Two tests read the stylesheet as `new URL("../theme.css", import.meta.url)`
  from `src/lib/`.
- `src/ui/button.tsx` is byte-identical in both packages (`git diff` of the two blobs is empty).
  The other primitives are unique: `popover.tsx` (theme), `dialog.tsx`, `textarea.tsx`,
  `tooltip.tsx` (feedback).
- No exported name appears in both packages. Theme exports `THEMES`, `ThemeMenu`,
  `ThemeProvider`, `useTheme`, `themeInitScript` and others. Feedback exports `FeedbackButton`,
  `FeedbackDialog`, `FeedbackSend`, `MAX_BYTES` and others.
- Release tags on the remote (`git ls-remote --tags origin`): `chat-v0.18.0`,
  `chat-contract-v0.18.0`, `theme-v0.1.0`, `feedback-v0.1.0` and `ui-v0.1.0`, all on `b588efa`.
- npmjs.org on 2026-12-17: `@shadowsongs-hub/theme` and `@shadowsongs-hub/feedback` have
  `0.0.0-stage` and `0.1.0`. `@shadowsongs-hub/ui` does not exist (`npm view` answers 404).
- The repository variable `NPM_PUBLISH_ENABLED` is `false` (`gh variable list`, 2026-12-17).
- `release.yml` job `publish` runs `pnpm install`, then `pnpm lint`, `pnpm typecheck`, `pnpm test`.
  It has no Playwright install step. `ci.yml` has one:
  `pnpm exec playwright install --with-deps chromium`. A manual Release run on 2026-12-17
  failed in its `pnpm test` step.
- `eslint.config.js`, `tsconfig.json` and `vitest.config.ts` match `packages/*` by glob. They
  need no change.
- `pnpm-workspace.yaml` lists `packages/*`. It needs no change.

## Goals / Non-Goals

**Goals:**

- One package `@shadowsongs-hub/ui` 0.1.0 in `packages/ui`, with the exports `.`, `./theme`,
  `./theme.css`, `./feedback` and `./package.json`.
- `packages/theme` and `packages/feedback` are gone, and nothing in the repo names their npm
  packages or paths, except the CHANGELOG history of other packages.
- Release config, release scripts, smoke fixtures, playground and docs name the new package.
- The Release workflow's publish job can run the browser-mode tests.
- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm -r build`,
  `pnpm build`, `pnpm smoke:next`, the Vite smoke, CI and repo-guards pass.

**Non-Goals:**

- No change to any component, hook, function or token. The exported names and their behaviour
  stay the same.
- No change to the chat packages, except the install text in `packages/chat/README.md`.
- No npm work. Creating `@shadowsongs-hub/ui` on npmjs.org, its Trusted Publisher, and any
  `npm deprecate` of the old packages are operator steps (Migration Plan).
- No change to the old `theme-v0.1.0` and `feedback-v0.1.0` tags.

## Decisions

**D1 [planner-decided, H3] One flat source tree.** Move both `src/` trees into `packages/ui/src/`
with the same sub-folders: `lib/`, `components/`, `ui/`. The two index files become entry files:
`packages/theme/src/index.ts` -> `packages/ui/src/theme.ts`, and
`packages/feedback/src/index.ts` -> `packages/ui/src/feedback.ts`. `src/theme.css` keeps its place.
No file name collides except `ui/button.tsx` (D2) and `index.ts`.
Every moved file keeps its relative imports, so the moves are pure `git mv` renames.
Rejected: nested `src/theme/` and `src/feedback/` folders with a shared `src/primitives/`. That
rewrites the imports of every component and test, and adds about 20 content edits for no
consumer-visible gain.

**D2 [A2, per agent-practices DR3] One `Button` primitive.** Keep `packages/theme/src/ui/button.tsx`
as `packages/ui/src/ui/button.tsx`. Delete the feedback copy. The two files are byte-identical
(Context), and both components already import it as `../ui/button.tsx`. The primitives in
`src/ui/` stay private: no export names them.

**D3 [planner-decided, H3] The root export re-exports both entries.** New file
`packages/ui/src/index.ts`:

```ts
// Public API of @shadowsongs-hub/ui. ./theme and ./feedback export each part on its own,
// ./theme.css is the stylesheet, and the primitives in src/ui/ stay private.
export * from "./theme.ts";
export * from "./feedback.ts";
```

This is safe because no name is exported by both (Context). Rejected: a root that exports only
the theme API (a surprise for `import { FeedbackButton } from "@shadowsongs-hub/ui"`), and an
empty root (the ticket names `.` as an export).
`packages/ui/src/theme.ts` keeps the content of the old theme index. Only its first comment line
changes to name `@shadowsongs-hub/ui/theme`.

**D4 [A1, copies `packages/theme/package.json`] The manifest.** `packages/ui/package.json` is the
theme manifest (moved with `git mv`) with these changes:

- `name` `@shadowsongs-hub/ui`, `version` `0.1.0`.
- `description`: "Theme picker with 17 themes and Light, Dark and System modes, the theme tokens as
  one CSS file, and a feedback button and dialog."
- `keywords`: the union of both packages' keywords.
- `repository.directory` `packages/ui`.
- `exports`:

  ```json
  {
    ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
    "./theme": { "types": "./dist/theme.d.ts", "default": "./dist/theme.js" },
    "./theme.css": "./dist/theme.css",
    "./feedback": { "types": "./dist/feedback.d.ts", "default": "./dist/feedback.js" },
    "./package.json": "./package.json"
  }
  ```

- `main`, `types`, `files`, `sideEffects` (`["*.css"]`), `scripts.build` (it copies
  `src/theme.css` to `dist/theme.css`), `peerDependencies`, `dependencies` and `publishConfig`
  stay as they are. The dependency sets of the two packages are equal.

`packages/theme/LICENSE` and `packages/theme/tsconfig.build.json` move to `packages/ui/`. The
feedback copies are deleted (they are byte-identical).

**D5 [A1, per the `ui-v0.1.0` tag on `b588efa`] Release config.**
- `release-please-config.json`: replace the `packages/theme` and `packages/feedback` entries with
  `"packages/ui": { "component": "ui", "changelog-path": "CHANGELOG.md" }`. The linked-versions
  plugin stays `chat` and `chat-contract`.
- `.release-please-manifest.json`: replace the two entries with `"packages/ui": "0.1.0"`.
  The remote tag `ui-v0.1.0` already exists, so release-please and `release-please-lint` see the
  manifest version as released.
- `scripts/release-please-config.ts`: `PACKAGES` holds `packages/chat`, `packages/chat-contract`,
  `packages/ui`; `INDEPENDENT_COMPONENTS` is `["ui"]`. Update its doc comments.

**D6 [planner-decided, H3] The pull request title is `refactor(ui): ...`.** release-please then
opens no release pull request for this change. `0.1.0` is the version the ticket names, its tag
exists (D5), and `release.yml` publishes it because npmjs.org has no `@shadowsongs-hub/ui@0.1.0`.
Rejected: `feat(ui): ...`. A `feat` after the `ui-v0.1.0` tag makes release-please propose `ui`
`0.2.0` before `0.1.0` is ever published. The change also edits `packages/chat/README.md`, so it
would raise the chat pair to `0.19.0` for a README edit. The body of the commit says the change
is breaking for consumers of the old package names (they install a new package name, so no
version of theirs breaks).

**D7 [A1, extends the existing scripts] Scripts.**
- `scripts/check-versions.ts`: `DEFAULT_MANIFESTS` keys `chat`, `chatContract`, `ui`
  (`packages/ui/package.json`). The `names` map gets `ui: "ui"`. Doc comments say three packages.
- `scripts/release-plan.ts`: `PUBLISH_ORDER` is `chatContract`, `chat`, `ui`. The outputs are
  `published`, `to_publish`, `chat_version`, `ui_version`.
- `scripts/smoke.ts`: `RegistryVersions` is `{ chat, ui }`. `VERSION_FLAGS` is `--chat-version`
  and `--ui-version`. `SMOKE_PACKAGES` is `@shadowsongs-hub/chat` and `@shadowsongs-hub/ui`.
  `installInto` and `prepareDockerContext` install and pin those two. Usage text and comments
  follow.
- `scripts/pack-chat.ts`: `PACKAGE_DIRS` is `packages/chat-contract`, `packages/chat`,
  `packages/ui`.
- `scripts/playground.ts`: import `parseCustomProperties` and `THEMES` from
  `../packages/ui/src/lib/tokens` and `../packages/ui/src/lib/themes`. Pack `packages/chat` and
  `packages/ui` and install the two tarballs. Read the stylesheet from `packages/ui/src/theme.css`.

**D8 [planner-decided, H3] The fixtures cover every export.**
- `smoke/vite/src/App.tsx` imports `ThemeMenu`, `ThemeProvider`, `FeedbackButton` and
  `FeedbackSend` from the root `@shadowsongs-hub/ui`.
- `smoke/next/src/app/page.tsx` imports from `@shadowsongs-hub/ui/theme` and
  `@shadowsongs-hub/ui/feedback`. `smoke/next/src/app/layout.tsx` imports from
  `@shadowsongs-hub/ui/theme`.
- Both fixture stylesheets import `@shadowsongs-hub/ui/theme.css` and have one `@source` line for
  `@shadowsongs-hub/ui/dist`, in place of the theme and feedback lines.
- `playground/src/App.tsx` and `playground/vite.config.ts` import from `@shadowsongs-hub/ui/theme`
  and `@shadowsongs-hub/ui/feedback`. `playground/src/index.css` imports
  `@shadowsongs-hub/ui/theme.css` and has one `@source` line for `@shadowsongs-hub/ui/dist`.
So the Vite smoke resolves `.`, and the Next.js smoke and the playground check resolve `./theme`,
`./feedback` and `./theme.css`. `./package.json` is a plain file export and needs no fixture.
Rejected: all fixtures on one import style. Then one export would go unchecked by any build.
`playground/pnpm-lock.yaml` does not change: the playground installs the workspace tarballs after
`pnpm install --frozen-lockfile`, so its lockfile never names them.

**D9 [A1, copies `.github/workflows/ci.yml`] The Playwright step.** In `release.yml` job
`publish`, add `- run: pnpm exec playwright install --with-deps chromium` after
`pnpm install --frozen-lockfile` and before `pnpm lint`, with the same comment as in `ci.yml`.
Replace the outputs `theme_version` and `feedback_version` with
`ui_version: ${{ steps.plan.outputs.ui_version }}`. In job `verify-published`, each smoke step
gets `UI_VERSION` and passes `--chat-version "$CHAT_VERSION" --ui-version "$UI_VERSION"`.
`verify-published` runs no tests, so it needs no Chromium. Update the header comment: three
packages, the chat pair linked, `ui` on its own version.

**D10 [A1] Docs.**
- `packages/ui/README.md`: one README, made from both old READMEs. Sections: the package and its
  exports, Install, Stylesheet (one `@import` and one `@source` line), Theme (the theme README's
  wiring, Vite, Next.js, `ThemeProvider` config and `ThemeMenu` sections, with imports from
  `@shadowsongs-hub/ui/theme`), Feedback (the feedback README's usage, props, payload and optional
  features, with imports from `@shadowsongs-hub/ui/feedback`), Development. Move it with
  `git mv packages/theme/README.md packages/ui/README.md`, then edit it, so history follows.
- `packages/ui/src/theme.css`: its header comment names `@shadowsongs-hub/ui/theme.css`.
- `README.md`, `AGENTS.md` (the package table has three rows; `@shadowsongs-hub/ui` in
  `packages/ui` with its own version; "Four React UI packages" becomes three, and the package rules
  that say "four package directories" say three), `docs/chat-package.md`.
- `packages/chat/README.md` section "Theme variables": install `@shadowsongs-hub/ui`, import
  `@shadowsongs-hub/ui/theme.css`, `@source` `@shadowsongs-hub/ui/dist`, links to
  `../ui/README.md#install` and `../ui/README.md#stylesheet`.
- `.github/PULL_REQUEST_TEMPLATE.md`: the example `fix(theme): ...` becomes `fix(ui): ...`.
- `.github/workflows/release-please.yml`: the header comment names `packages/ui`.
Keep the repo public-safe: no internal ticket ids, host names or private repo names in any file
(the `public-repo-hygiene` guard).

**D11 [A1, per the repo rule "extend an existing test before adding a new one"] Tests.** No new
test function. Update the data of the existing tests:
- `scripts/check-versions.test.ts`: three manifests, `ui` at `0.1.0`. TC3 uses a `ui` manifest
  with no version, and a missing `ui` manifest.
- `scripts/release-plan.test.ts`: the plan publishes `packages/ui`; the E401 case names `ui`;
  `PUBLISH_ORDER` keys are `chatContract`, `chat`, `ui`.
- `scripts/release-please-config.test.ts`: the package list, the independent-component case and
  the manifest cases use `packages/ui` and component `ui`.
- `scripts/smoke.test.ts`: the flag cases use `--chat-version` and `--ui-version`; the tarball
  cases use `shadowsongs-hub-ui-0.1.0.tgz` and name `@shadowsongs-hub/ui`.
The package tests (`ThemeMenu.test.tsx`, `FeedbackDialog.test.tsx`, the `lib` tests) move with
their code and change nothing. The export map is proven by the fixture builds (D8), not by a unit
test.

**D12 [planner-decided, H3] Size.** 33 files get new or changed content (listed in `tasks.md`).
29 files move with no content change (`git mv`, D1), and 6 files are deleted. The 40-file limit
counts files that are written or edited, so a pure rename does not count. The change cannot be
split: any part that adds `packages/ui` without removing the old packages, or the reverse, fails
the release-config and version tests that list exactly the released packages.

**D13 [A1] No visible UI change.** No component, class or token changes. The playground and the
smoke apps render the same components from a new import path. So no design board is needed, and
the change has no render task.

## Reuse

Searched with `git grep` on `origin/main` for: `ui/button`, `buttonVariants`, `PACKAGE_DIRS`,
`DEFAULT_MANIFESTS`, `PUBLISH_ORDER`, `VERSION_FLAGS`, `playwright install`.

- `packages/theme/src/ui/button.tsx` and `packages/feedback/src/ui/button.tsx`: duplicates. Keep
  one (D2).
- `scripts/check-versions.ts`, `release-plan.ts`, `release-please-config.ts`, `smoke.ts`,
  `pack-chat.ts`, `playground.ts`: extended in place (D5, D7). No new script.
- The `ci.yml` Playwright step: copied into `release.yml` (D9).
- `packages/theme/package.json`, `tsconfig.build.json`, `LICENSE`: moved and reused as the `ui`
  package files (D4).

## Risks / Trade-offs

- **R1** The `release-please-lint` guard may check that each released component's tag matches the
  manifest, and the leftover `theme-v0.1.0` and `feedback-v0.1.0` tags no longer match a manifest
  entry -> run repo-guards on the pull request. If it fails on the old tags, report it in the pull
  request and stop; do not delete or move a tag (tags are shared release history).
- **R2** `pnpm-lock.yaml` lists importers `packages/theme` and `packages/feedback` -> regenerate it
  with `pnpm install` (no `--frozen-lockfile`), then confirm `pnpm install --frozen-lockfile`
  passes. The dependency set is unchanged, so only the importer entries should change.
- **R3** The release job cannot publish a package name that has no Trusted Publisher on
  npmjs.org -> the Migration Plan step. Publishing is off (`NPM_PUBLISH_ENABLED` is `false`), so
  the merge publishes nothing and fails nothing.
- **R4** A Next.js server `layout.tsx` imports `@shadowsongs-hub/ui/theme`, an entry that also
  exports client components -> this is the same as today's import of `@shadowsongs-hub/theme` from
  the layout, which builds. The Next.js smoke checks it.
- **R5** `git mv` of a whole folder can turn into delete-and-add if a file is also edited heavily
  -> move first, edit after, as `tasks.md` orders it, so review sees renames.

## Migration Plan

Nothing in this list blocks the merge or CI. It is needed only before `@shadowsongs-hub/ui` can be
published by the Release workflow.

1. On npmjs.org, create `@shadowsongs-hub/ui` the way `@shadowsongs-hub/theme` was created:
   a `0.0.0-stage` placeholder version (theme has `0.0.0-stage`, published 2026-12-17).
   Verify: `npm view @shadowsongs-hub/ui versions` lists `0.0.0-stage`.
2. Add a Trusted Publisher for `@shadowsongs-hub/ui`: this repository, workflow file
   `release.yml`, as the header of `release.yml` says.
3. When the operator turns publishing on (`NPM_PUBLISH_ENABLED` `true`), run the Release
   workflow. Expected: the plan step prints `to_publish=packages/ui` (and any chat version not
   yet on npm), the publish step passes, and `verify-published` passes.
   Verify: `npm view @shadowsongs-hub/ui@0.1.0 version` prints `0.1.0`.
4. Optional, the operator's choice: `npm deprecate` `@shadowsongs-hub/theme` and
   `@shadowsongs-hub/feedback` with a message that points to `@shadowsongs-hub/ui/theme` and
   `@shadowsongs-hub/ui/feedback`.

Rollback: revert the merge commit. Nothing was published, so nothing on npmjs.org needs a fix.
