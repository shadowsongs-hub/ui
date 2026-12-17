## Why

The repo publishes two small UI packages, `@shadowsongs-hub/theme` and `@shadowsongs-hub/feedback`.
They have the same dependencies, the same build, a byte-identical copy of the same `Button`
primitive, and an app needs both. One package with subpath exports is simpler to install, to
release and to keep in step.

The publish job in `.github/workflows/release.yml` also fails today. It runs `pnpm test`, which
includes the Chromium browser-mode tests, but it never installs Chromium. A manual run of the
Release workflow on 2026-12-17 failed in its `pnpm test` step.

## What Changes

- Add `packages/ui`, published as `@shadowsongs-hub/ui` at version `0.1.0`. It holds the source
  of `packages/theme` and `packages/feedback`.
- Subpath exports of `@shadowsongs-hub/ui`:
  - `.`: everything that `./theme` and `./feedback` export.
  - `./theme`: the old `@shadowsongs-hub/theme` API.
  - `./theme.css`: the old `@shadowsongs-hub/theme/theme.css` stylesheet.
  - `./feedback`: the old `@shadowsongs-hub/feedback` API.
  - `./package.json`.
- **BREAKING** Delete `packages/theme` and `packages/feedback`. The repo no longer releases
  `@shadowsongs-hub/theme` or `@shadowsongs-hub/feedback`. The published `0.1.0` versions stay on
  npmjs.org.
- The repo now releases three packages: the linked chat pair and the independent `ui`.
- Update release-please config and manifest, the release scripts and their tests, the smoke
  fixtures, the playground, the docs and the lockfile to the new package.
- `release.yml`: install Chromium in the publish job before `pnpm test`. Replace the
  `theme_version` and `feedback_version` outputs with `ui_version`, and the smoke flags
  `--theme-version` and `--feedback-version` with `--ui-version`.

## Impact

- Packages: `packages/ui` (new), `packages/theme` and `packages/feedback` (deleted),
  `packages/chat/README.md` (install text only).
- Scripts: `check-versions`, `release-plan`, `release-please-config`, `smoke`, `pack-chat`,
  `playground`, and the tests of the first four.
- CI: `release.yml`, `release-please.yml` (header comment), the pull request template example.
- Fixtures: `smoke/vite`, `smoke/next`, `playground`.
- Consumers: an app moves from `@shadowsongs-hub/theme` and `@shadowsongs-hub/feedback` to
  `@shadowsongs-hub/ui/theme` and `@shadowsongs-hub/ui/feedback`, and changes its CSS import and
  `@source` line. The exported names do not change.
- npmjs.org: `@shadowsongs-hub/ui` must exist with a Trusted Publisher before the release job can
  publish it. That is an operator step after merge (see `design.md`, Migration Plan).
