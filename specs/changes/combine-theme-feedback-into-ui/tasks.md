<!-- opsx:tdd-header:begin -->
## Test rule for this change

A test case (TC) in this file names a behaviour that must hold. It is not a request for a new test function.

1. Before you write a test, find the tests that already drive the same code. Extend one, or add a parametrize row.
2. Write a new test function only for a behaviour that no existing test fails on.
3. See each new test fail without your change. A test that passes before the change proves nothing.
4. Cover every TC: with a new test, with an extended test, or with a note under the task, `covered by <test name>`.
5. State two numbers in the pull request: new unit test functions and added source lines. Above 5 new tests and above 1 test for each 10 added source lines, state the reason.
6. A task on a Makefile, a prompt, a document, a preset or a migration gets no unit test. Its proof is the command in its Validation line, run and quoted in the pull request.

The `testing` context has the full rules. It wins over any other test instruction in this file.
<!-- opsx:tdd-header:end -->

<!-- opsx:repos-table:begin -->
## Repositories & Branches

| Repo | Path | Branch | Role |
|------|------|--------|------|
| `ui` | `~/repos/ui` | `feat/combine-theme-feedback-into-ui` | Code changes — merge theme and feedback into packages/ui, release config, scripts, fixtures, docs, release.yml |
<!-- opsx:repos-table:end -->

## 1. Move the source into packages/ui

<!-- opsx:phase-summary:1:begin -->
**Goal**: Move both packages' source into one tree with pure renames (D1, D2).
**Input**: origin/main with packages/theme and packages/feedback.
**Output**: packages/ui holds all source; old package dirs gone; one Button.
**Validation**: git status shows renames and the listed deletions only.
<!-- opsx:phase-summary:1:end -->


- [ ] 1.1 `git mv packages/theme packages/ui` (D1). This moves the theme `package.json`, `README.md`,
      `LICENSE`, `tsconfig.build.json`, `src/` with `lib/`, `components/`, `ui/button.tsx`,
      `ui/popover.tsx`, `index.ts` and `theme.css`. Then `git mv packages/ui/src/index.ts
      packages/ui/src/theme.ts`.
<!-- opsx:tdd:1.1:begin -->
  - **Input**: git mv packages/theme packages/ui && git mv packages/ui/src/index.ts packages/ui/src/theme.ts && git status --short
  - **Expected Output**: Only R (rename) lines for packages/theme/* -> packages/ui/*
  - **Validation**: git status shows renames, no M lines; packages/theme does not exist
<!-- opsx:tdd:1.1:end -->
- [ ] 1.2 `git mv` the feedback source into the same tree (D1, D2): `src/lib/feedback.ts`,
      `src/components/FeedbackButton.tsx`, `FeedbackDialog.tsx`, `FeedbackDialog.test.tsx`,
      `src/ui/dialog.tsx`, `src/ui/textarea.tsx`, `src/ui/tooltip.tsx`, and
      `src/index.ts` -> `packages/ui/src/feedback.ts`. Delete the rest of `packages/feedback`:
      `src/ui/button.tsx` (byte-identical to the kept one), `package.json`, `README.md`,
      `LICENSE`, `tsconfig.build.json`. `packages/feedback` no longer exists.
<!-- opsx:tdd:1.2:begin -->
  - **Input**: git mv each listed feedback file into packages/ui/src/; git rm the rest of packages/feedback; git status --short
  - **Expected Output**: R lines for the 8 moved files, D lines for button.tsx, package.json, README.md, LICENSE, tsconfig.build.json
  - **Validation**: ls packages exits with chat, chat-contract, ui only
<!-- opsx:tdd:1.2:end -->
- [ ] 1.3 Commit the moves alone before any content edit, so `git log --follow` and review see
      renames (R5).

## 2. Make packages/ui the package

<!-- opsx:phase-summary:2:begin -->
**Goal**: Give packages/ui its entries, manifest, stylesheet comment and README.
**Input**: Phase 1 tree.
**Output**: @shadowsongs-hub/ui 0.1.0 with exports ., ./theme, ./theme.css, ./feedback, ./package.json.
**Validation**: pnpm -r build writes the expected dist files.
<!-- opsx:phase-summary:2:end -->


- [ ] 2.1 Add `packages/ui/src/index.ts` with the two `export *` lines of D3. Change the first
      comment line of `packages/ui/src/theme.ts` to name `@shadowsongs-hub/ui/theme`.
- [ ] 2.2 Edit `packages/ui/package.json` as D4 says: name, version `0.1.0`, description,
      keywords, `exports` with `.`, `./theme`, `./theme.css`, `./feedback`, `./package.json`,
      `repository.directory`.
<!-- opsx:tdd:2.2:begin -->
  - **Input**: pnpm -r build && node -e "for (const s of ['@shadowsongs-hub/ui','@shadowsongs-hub/ui/theme','@shadowsongs-hub/ui/feedback','@shadowsongs-hub/ui/theme.css','@shadowsongs-hub/ui/package.json']) console.log(require.resolve(s, {paths:['packages/ui']}))" (or the smoke builds of 6.2)
  - **Expected Output**: packages/ui/dist holds index.js, theme.js, feedback.js, their .d.ts files and theme.css; every subpath resolves
  - **Validation**: Build exits 0; the smoke builds of 6.2 resolve each export
  - **Note**: No unit test for the export map: the fixture builds prove it (design D8, D11).
<!-- opsx:tdd:2.2:end -->
- [ ] 2.3 Edit the header comment of `packages/ui/src/theme.css` to name
      `@shadowsongs-hub/ui/theme.css` (D10).
- [ ] 2.4 Rewrite `packages/ui/README.md` from both old READMEs, with the sections of D10.

## 3. Release config and scripts

<!-- opsx:phase-summary:3:begin -->
**Goal**: Point release-please, the version check, the release plan, smoke and pack scripts at ui.
**Input**: Phase 2 package.
**Output**: Config, manifest, scripts and their tests name chat, chat-contract and ui only; lockfile regenerated.
**Validation**: pnpm vitest run scripts/ and pnpm install --frozen-lockfile pass.
<!-- opsx:phase-summary:3:end -->


- [ ] 3.1 Edit `release-please-config.json` and `.release-please-manifest.json` (D5).
- [ ] 3.2 Edit `scripts/release-please-config.ts` and update the data in
      `scripts/release-please-config.test.ts` (D5, D11).
<!-- opsx:tdd:3.2:begin -->
  - **Input**: pnpm vitest run scripts/release-please-config.test.ts
  - **Expected Output**: All tests pass against the real config and manifest
  - **Validation**: Zero failures
  - **Test Cases (behaviours to cover):**
    - TC1: checkPackages on the real release-please-config.json → no problems; a config that still lists packages/theme → a problem naming packages/theme
    - TC2: checkLinkedVersions with a linked group that names ui → a problem naming component "ui"
    - TC3: checkManifestVersions with packages/ui 0.1.0 in manifest and package.json → no problems; manifest 0.2.0 vs package.json 0.1.0 → a problem naming packages/ui and both values
<!-- opsx:tdd:3.2:end -->
- [ ] 3.3 Edit `scripts/check-versions.ts` and `scripts/check-versions.test.ts` (D7, D11).
<!-- opsx:tdd:3.3:begin -->
  - **Input**: pnpm vitest run scripts/check-versions.test.ts && pnpm lint
  - **Expected Output**: Tests pass; lint prints chat 0.18.0, chat-contract 0.18.0, ui 0.1.0
  - **Validation**: Zero failures, exit 0
  - **Test Cases (behaviours to cover):**
    - TC1: checkVersions on chat 0.18.0, chat-contract 0.18.0, ui 0.1.0 → ok with three versions
    - TC2: covered by the existing chat-pair mismatch test (unchanged)
    - TC3: a ui manifest with no version, or a missing ui manifest → not ok, message names that path
<!-- opsx:tdd:3.3:end -->
- [ ] 3.4 Edit `scripts/release-plan.ts` and `scripts/release-plan.test.ts` (D7, D11).
<!-- opsx:tdd:3.4:begin -->
  - **Input**: pnpm vitest run scripts/release-plan.test.ts
  - **Expected Output**: All tests pass
  - **Validation**: Zero failures
  - **Test Cases (behaviours to cover):**
    - TC1: planRelease with chat pair published and ui missing at 0.1.0 → toPublish is [packages/ui]
    - TC2: an E401 on ui only → plan not ok, message names @shadowsongs-hub/ui@0.1.0
    - TC3: PUBLISH_ORDER keys → [chatContract, chat, ui]
<!-- opsx:tdd:3.4:end -->
- [ ] 3.5 Edit `scripts/smoke.ts`, `scripts/smoke.test.ts` and `scripts/pack-chat.ts` (D7, D11).
<!-- opsx:tdd:3.5:begin -->
  - **Input**: pnpm vitest run scripts/smoke.test.ts
  - **Expected Output**: All tests pass
  - **Validation**: Zero failures
  - **Test Cases (behaviours to cover):**
    - TC1: parseSmokeArgs(['vite','--from','registry','--chat-version','0.18.0','--ui-version','0.1.0']) → ok with versions {chat, ui}
    - TC2: --from registry missing --chat-version or --ui-version → error names the missing flag; --theme-version → error 'Unknown argument'
    - TC3: findTarballs with no ui tarball, or two ui tarballs → SmokeError naming @shadowsongs-hub/ui
<!-- opsx:tdd:3.5:end -->
- [ ] 3.6 Edit `scripts/playground.ts` (D7).
- [ ] 3.7 Regenerate `pnpm-lock.yaml` with `pnpm install`, then confirm
      `pnpm install --frozen-lockfile` passes (R2).
<!-- opsx:tdd:3.7:begin -->
  - **Input**: pnpm install && pnpm install --frozen-lockfile
  - **Expected Output**: Both exit 0; the lockfile diff only swaps the packages/theme and packages/feedback importers for packages/ui
  - **Validation**: Exit 0, git diff pnpm-lock.yaml shows no version changes of third-party packages
<!-- opsx:tdd:3.7:end -->

## 4. Fixtures and playground

<!-- opsx:phase-summary:4:begin -->
**Goal**: Move the fixtures and playground to the new import paths so every export is built (D8).
**Input**: Phase 3 scripts.
**Output**: Vite smoke imports the root; Next.js smoke and playground import subpaths and ui/theme.css.
**Validation**: Covered by 6.1 and 6.2.
<!-- opsx:phase-summary:4:end -->


- [ ] 4.1 Edit `smoke/vite/src/App.tsx` and `smoke/vite/src/index.css` (D8).
- [ ] 4.2 Edit `smoke/next/src/app/page.tsx`, `smoke/next/src/app/layout.tsx` and
      `smoke/next/src/app/globals.css` (D8).
- [ ] 4.3 Edit `playground/src/App.tsx`, `playground/src/index.css` and
      `playground/vite.config.ts` (D8). Do not touch `playground/pnpm-lock.yaml`.

## 5. Workflows and docs

<!-- opsx:phase-summary:5:begin -->
**Goal**: Fix the Release Playwright gap and update every doc and workflow comment.
**Input**: Phases 1-4.
**Output**: release.yml installs Chromium and uses ui_version; docs name @shadowsongs-hub/ui.
**Validation**: The 5.4 grep prints nothing.
<!-- opsx:phase-summary:5:end -->


- [ ] 5.1 Edit `.github/workflows/release.yml`: the Playwright step in `publish`, the
      `ui_version` output, the `--ui-version` smoke flags and the header comment (D9).
<!-- opsx:tdd:5.1:begin -->
  - **Input**: Read the diff of .github/workflows/release.yml
  - **Expected Output**: The publish job runs pnpm exec playwright install --with-deps chromium before pnpm lint; outputs and smoke steps use ui_version and --ui-version
  - **Validation**: git grep -n 'theme_version\|feedback_version\|--theme-version\|--feedback-version' prints nothing
<!-- opsx:tdd:5.1:end -->
- [ ] 5.2 Edit the header comment of `.github/workflows/release-please.yml` and the example in
      `.github/PULL_REQUEST_TEMPLATE.md` (D10).
- [ ] 5.3 Edit `README.md`, `AGENTS.md`, `docs/chat-package.md` and the "Theme variables" section
      of `packages/chat/README.md` (D10).
- [ ] 5.4 Check that no file outside a `CHANGELOG.md` names the old packages or paths:
      `git grep -nE '@shadowsongs-hub/(theme|feedback)\b|packages/(theme|feedback)\b' -- ':!**/CHANGELOG.md' ':!specs/'`
      prints nothing.
<!-- opsx:tdd:5.4:begin -->
  - **Input**: git grep -nE '@shadowsongs-hub/(theme|feedback)\b|packages/(theme|feedback)\b' -- ':!**/CHANGELOG.md' ':!specs/'
  - **Expected Output**: No output
  - **Validation**: grep exits 1 (no match)
<!-- opsx:tdd:5.4:end -->

## 6. Verify

<!-- opsx:phase-summary:6:begin -->
**Goal**: Prove the done-when of the ticket.
**Input**: Phases 1-5.
**Output**: All local commands, smoke builds, CI and repo-guards pass.
**Validation**: 6.1-6.3 commands exit 0 and checks are green.
<!-- opsx:phase-summary:6:end -->


- [ ] 6.1 Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`,
      `pnpm -r build` and `pnpm build`. All pass. `pnpm -r build` writes
      `packages/ui/dist/index.js`, `theme.js`, `feedback.js`, their `.d.ts` files and `theme.css`.
<!-- opsx:tdd:6.1:begin -->
  - **Input**: pnpm install --frozen-lockfile && pnpm exec playwright install --with-deps chromium && pnpm lint && pnpm typecheck && pnpm test && pnpm -r build && pnpm build
  - **Expected Output**: Every command exits 0; the playground check prints all 17 themes found
  - **Validation**: Zero failures
<!-- opsx:tdd:6.1:end -->
- [ ] 6.2 Run `pnpm smoke:next`, then `pnpm tsx scripts/smoke.ts vite --from .registry-build`.
      Both builds pass, which resolves the `.`, `./theme`, `./feedback` and `./theme.css`
      exports (D8).
<!-- opsx:tdd:6.2:begin -->
  - **Input**: pnpm smoke:next && pnpm tsx scripts/smoke.ts vite --from .registry-build
  - **Expected Output**: Both apps build and each prints that the built CSS has .prose and the chat-only class
  - **Validation**: Both exit 0
<!-- opsx:tdd:6.2:end -->
- [ ] 6.3 Open the pull request with the title `refactor(ui): combine theme and feedback into
      @shadowsongs-hub/ui` (D6). CI and repo-guards pass. If `release-please-lint` fails on the
      old `theme-v0.1.0` or `feedback-v0.1.0` tags, say so in the pull request and stop (R1).
<!-- opsx:tdd:6.3:begin -->
  - **Input**: gh pr checks <pr>
  - **Expected Output**: CI check and repo-guards (release-please-lint, public-repo-hygiene) pass
  - **Validation**: All checks green; if release-please-lint fails on old tags, stop and report (design R1)
<!-- opsx:tdd:6.3:end -->

## 7. Operator follow-up

<!-- opsx:phase-summary:7:begin -->
**Goal**: Keep the declared npm setup ticket correct.
**Input**: Merged pull request.
**Output**: The npm setup ticket is left, corrected, or closed with a reason.
**Validation**: The ticket state matches what was merged.
<!-- opsx:phase-summary:7:end -->


- [ ] 7.1 **[OPS]** [OPS] Verify the declared npm setup ticket for `@shadowsongs-hub/ui` still matches what
      was built and merged (the package name, version `0.1.0`, the workflow file `release.yml`),
      then take exactly one of: leave it as filed; correct its steps in place; or close it with a
      reason if implementation made it unnecessary.

<!-- opsx:metadata:begin -->
---

## Enhancement Metadata

**Enhanced**: 2026-12-17
**Methodology**: Spec-Driven Development + TDD
**Enhancements Applied**:
- TDD Workflow Header
- Repositories & Branches table
- Phase summaries (Goal/Input/Output/Validation)
- Task-level TDD criteria on 13 task(s)
- 12 test case(s) across complex tasks
- 0 task(s) flagged [MANUAL] (blocking pause)
- 0 task(s) flagged [MANUAL-DEFER] (non-blocking)
- 1 task(s) flagged [OPS]
- 0 task(s) routed to Cross-Repo Follow-ups

**Status**: Ready for implementation.
<!-- opsx:metadata:end -->
