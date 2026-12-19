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
| `ui` | `~/repos/ui` | `feat/add-theme-allowlist` | Code changes — theme allowlist in packages/ui, tests, README |
<!-- opsx:repos-table:end -->

## 1. Config: the `themes` allowlist

<!-- opsx:phase-summary:1:begin -->
**Goal**: Accept and check the optional allowlist (D1, D2).
**Input**: origin/main with ui 0.1.0.
**Output**: resolveThemeConfig validates `themes`; allowedThemes helper exported.
**Validation**: pnpm exec vitest run --project unit packages/ui/src/lib/config.test.ts passes.
<!-- opsx:phase-summary:1:end -->


- [ ] 1.1 In `packages/ui/src/lib/config.ts`, add `readonly themes?: readonly ThemeId[]` to `ThemeConfig`
      and export `allowedThemes(config): readonly ThemeEntry[]` (D1). Extend `resolveThemeConfig` with the
      checks, messages, table-order normalisation and default fallback of D2. Set `themes` on the result only
      when the input gives it.
- [ ] 1.2 Extend `packages/ui/src/lib/config.test.ts`: valid subset, light/dark-only, each D2 error, omitted
      defaults outside the list, and the unchanged omitted-`themes` result.
<!-- opsx:tdd:1.2:begin -->
  - **Input**: pnpm exec vitest run --project unit packages/ui/src/lib/config.test.ts
  - **Expected Output**: All config tests pass; each new case fails on origin/main first
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: resolveThemeConfig({ storagePrefix: "docs" }) → covered by "defaults to System with the Notion themes" (result has no `themes` key, unchanged from 0.1.0)
    - TC2: resolveThemeConfig with themes ["nord", "gruvbox-light", "notion-dark", "notion-light"] → returns themes in table order ["notion-light", "gruvbox-light", "notion-dark", "nord"] and the Notion defaults
    - TC3: resolveThemeConfig with themes ["gruvbox-light", "gruvbox-dark"] and no defaults → defaultLight "gruvbox-light", defaultDark "gruvbox-dark"
    - TC4: resolveThemeConfig with a bad list → throws Error matching: unknown id → /"nope" is not a theme/; repeated id → /listed twice/; [] or dark-only list → /no light theme/; light-only list → /no dark theme/
    - TC5: resolveThemeConfig with themes ["gruvbox-light", "gruvbox-dark"] and defaultLight "notion-light" → throws /defaultLight: "notion-light" is not in themes/
<!-- opsx:tdd:1.2:end -->

## 2. State and init script

<!-- opsx:phase-summary:2:begin -->
**Goal**: Apply the list when reading storage and before paint (D3, D4).
**Input**: Phase 1 config.
**Output**: Stored ids outside the list fall back to defaults in state and the init script.
**Validation**: pnpm exec vitest run --project unit packages/ui/src/lib passes.
<!-- opsx:phase-summary:2:end -->


- [ ] 2.1 In `packages/ui/src/lib/state.ts`, make `parseThemeOfKind` reject ids outside
      `allowedThemes(config)`. Add the optional `config` parameter to `selectTheme` and `listedThemes` (D3).
- [ ] 2.2 Extend `packages/ui/src/lib/state.test.ts` for the D3 behaviour.
<!-- opsx:tdd:2.2:begin -->
  - **Input**: pnpm exec vitest run --project unit packages/ui/src/lib/state.test.ts
  - **Expected Output**: All state tests pass
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: stateFromStorage with a subset config and stored light "solarized-light" (not allowed) and dark "nord" (allowed) → { light: config.defaultLight, dark: "nord" }
    - TC2: selectTheme(state, "dracula", subsetConfig) where dracula is not allowed → returns the same state; without the config → covered by "in System mode, sets the preference of the kind and keeps System"
    - TC3: listedThemes("system", subsetConfig) → only the allowed entries, light first in table order; listedThemes(mode) without config → covered by "lists the themes of the mode's kind, or both kinds in System"
<!-- opsx:tdd:2.2:end -->
- [ ] 2.3 In `packages/ui/src/lib/init-script.ts`, build `kinds` from `allowedThemes(config)` (D4). Leave the
      script body unchanged.
- [ ] 2.4 Extend `packages/ui/src/lib/init-script.test.ts` for a stored id outside the list.
<!-- opsx:tdd:2.4:begin -->
  - **Input**: pnpm exec vitest run --project unit packages/ui/src/lib/init-script.test.ts
  - **Expected Output**: All init-script tests pass
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: run the script with config themes ["gruvbox-light", "gruvbox-dark"], stored mode "dark" and stored dark "nord" → data-theme "gruvbox-dark", dark class set
    - TC2: themes omitted → covered by "falls back to the default for a wrong-kind or unknown stored theme" and "applies the stored mode and the preference of its kind"
<!-- opsx:tdd:2.4:end -->

## 3. Provider and menu

<!-- opsx:phase-summary:3:begin -->
**Goal**: Guard selection and render only allowed themes (D5, D6, D7).
**Input**: Phases 1-2.
**Output**: Provider ignores disallowed ids; menu lists the subset or hides the list in light/dark-only mode.
**Validation**: pnpm test passes (unit and browser projects).
<!-- opsx:phase-summary:3:end -->


- [ ] 3.1 In `packages/ui/src/components/ThemeProvider.tsx`, pass the resolved config to `selectTheme` (D5).
- [ ] 3.2 Extend `packages/ui/src/components/ThemeProvider.test.tsx` for a stored id outside the list and a
      `select` of a disallowed id.
<!-- opsx:tdd:3.2:begin -->
  - **Input**: pnpm exec vitest run --project unit packages/ui/src/components/ThemeProvider.test.tsx
  - **Expected Output**: All provider tests pass
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: ThemeProvider with themes ["notion-light", "notion-dark", "tokyo-night"] and stored dark "nord" → useTheme().state.dark is "notion-dark"; clicking select("nord") leaves state.dark "notion-dark" and localStorage dark key not "nord"
<!-- opsx:tdd:3.2:end -->
- [ ] 3.3 In `packages/ui/src/components/ThemeMenu.tsx`, take rows from `listedThemes(state.mode, config)`.
      In light/dark-only mode render only the `Mode` label and mode control: no listbox, no footer line (D6).
- [ ] 3.4 Extend `packages/ui/src/components/ThemeMenu.test.tsx`: subset rows, and light/dark-only mode.
<!-- opsx:tdd:3.4:begin -->
  - **Input**: pnpm exec vitest run --project unit packages/ui/src/components/ThemeMenu.test.tsx
  - **Expected Output**: All menu tests pass
  - **Validation**: Zero failed tests
  - **Test Cases (behaviours to cover):**
    - TC1: open ThemeMenu under themes ["notion-light", "gruvbox-light", "notion-dark", "nord"] in System mode → options are exactly Notion Light, Gruvbox Light, Notion Dark, Nord
    - TC2: open ThemeMenu under themes ["gruvbox-light", "gruvbox-dark"] → mode radios Light/Dark/System present; no listbox "Themes"; no text "Light: "; clicking radio Dark sets data-theme "gruvbox-dark"
    - TC3: themes omitted → covered by "selects Nord in Dark mode and stores it under the prefix"
<!-- opsx:tdd:3.4:end -->
- [ ] 3.5 Add `packages/ui/src/components/ThemeMenu.browser.test.tsx` and its Tailwind entry
      `ThemeMenu.browser.css` (`@import "tailwindcss"`, `@import "../theme.css"`, `@source "../"`), following
      `packages/chat/src/components/Thread.layout.browser.test.tsx` (D7).
<!-- opsx:tdd:3.5:begin -->
  - **Input**: pnpm exec vitest run --project browser packages/ui/src/components/ThemeMenu.browser.test.tsx
  - **Expected Output**: 1 test passes in Chromium
  - **Validation**: Zero failed tests; the test fails if the listbox or footer is rendered
  - **Test Cases (behaviours to cover):**
    - TC1: in Chromium, open ThemeMenu under themes ["gruvbox-light", "gruvbox-dark"], click radio Dark → popover holds the three mode radios and no listbox; getComputedStyle(document.documentElement) --background equals the gruvbox-dark value from theme.css
<!-- opsx:tdd:3.5:end -->

## 4. Docs

<!-- opsx:phase-summary:4:begin -->
**Goal**: Document the field and its three uses.
**Input**: Phases 1-3.
**Output**: README section with three examples.
**Validation**: pnpm lint exits 0.
<!-- opsx:phase-summary:4:end -->


- [ ] 4.1 In `packages/ui/README.md` under `### ThemeProvider config`, document `themes`, its rules (D2), the
      fallback for stored ids (R1), and three examples: all themes (omitted), a curated subset, light/dark only.
<!-- opsx:tdd:4.1:begin -->
  - **Input**: pnpm lint && pnpm build
  - **Expected Output**: Exit 0
  - **Validation**: README shows the three examples; no private names
<!-- opsx:tdd:4.1:end -->

## 5. Verify

<!-- opsx:phase-summary:5:begin -->
**Goal**: Prove the done criteria of the ticket.
**Input**: Phases 1-4.
**Output**: Green checks and UI evidence in the PR body.
**Validation**: lint, typecheck, test, -r build, public-repo-hygiene and release-please-lint pass.
<!-- opsx:phase-summary:5:end -->


- [ ] 5.1 Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm -r build` from the repo root. All pass.
<!-- opsx:tdd:5.1:begin -->
  - **Input**: pnpm lint && pnpm typecheck && pnpm test && pnpm -r build
  - **Expected Output**: Each command exits 0
  - **Validation**: Zero failed tests across the unit and browser projects
<!-- opsx:tdd:5.1:end -->
- [ ] 5.2 Render check: run `pnpm playground`, open the theme menu, and confirm the default menu matches
      `origin/main` (all 17 themes, footer line). Save a screenshot of the light/dark-only menu from the
      Chromium test (3.5). Write `## UI evidence` in the PR body with both, per the Visual Delta in `design.md`.
<!-- opsx:tdd:5.2:begin -->
  - **Input**: pnpm playground, then open the theme menu in the served page
  - **Expected Output**: Default menu identical to origin/main; light/dark-only screenshot shows only the mode control
  - **Validation**: PR body has a `## UI evidence` section with both screenshots
<!-- opsx:tdd:5.2:end -->
- [ ] 5.3 Public-repo hygiene: no internal ticket keys, app names, host names or private repo names in code,
      comments, tests, the commit or the PR text. Use a Conventional Commit `feat(ui): ...` so
      release-please-lint passes.
<!-- opsx:tdd:5.3:begin -->
  - **Input**: git log --format=%B origin/main..HEAD; git diff origin/main --stat
  - **Expected Output**: feat(ui): subject; no ticket keys, app names, host names or private repo names
  - **Validation**: public-repo-hygiene and release-please-lint checks pass on the PR
<!-- opsx:tdd:5.3:end -->

<!-- opsx:metadata:begin -->
---

## Enhancement Metadata

**Enhanced**: 2026-12-19
**Methodology**: Spec-Driven Development + TDD
**Enhancements Applied**:
- TDD Workflow Header
- Repositories & Branches table
- Phase summaries (Goal/Input/Output/Validation)
- Task-level TDD criteria on 10 task(s)
- 15 test case(s) across complex tasks
- 0 task(s) flagged [MANUAL] (blocking pause)
- 0 task(s) flagged [MANUAL-DEFER] (non-blocking)
- 0 task(s) flagged [OPS]
- 0 task(s) routed to Cross-Repo Follow-ups

**Status**: Ready for implementation.
<!-- opsx:metadata:end -->
