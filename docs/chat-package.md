# Chat package

The consumer documentation for `@shadowsongs-hub/chat` and `@shadowsongs-hub/chat-contract` is in
[packages/chat/README.md](../packages/chat/README.md): the install, the thread, the features and the
chat turn contract.

## Releasing

Versions come from Conventional Commits. Do not edit `version` by hand.

The four UI packages release to npmjs.org (`https://registry.npmjs.org`). The chat pair is
linked. `packages/theme` and `packages/feedback` each have their own version.

1. A `feat` or `fix` commit that changes `packages/chat` or `packages/chat-contract` opens a release PR.
2. The release PR raises both chat versions to the same value and writes both CHANGELOGs.
3. A `feat` or `fix` commit that changes `packages/theme` or `packages/feedback` raises only that
   package, in the release PR, and writes only its own CHANGELOG. The chat pair stays where it is.
4. A person reads the release PR and merges it.
5. The merge starts `release.yml`. When the repository variable `NPM_PUBLISH_ENABLED` is `true`, it
   publishes every package whose version is not yet on npmjs.org, in order: chat-contract, chat, theme,
   feedback. It publishes with npm Trusted Publishing (OIDC), so no npm token is stored. It then runs
   `verify-published`, which installs chat, theme and feedback each at its own version. While the
   variable is not `true`, the release run publishes nothing and prints a notice.
6. Commits outside the four package directories release nothing.
7. Other commit types, such as `docs`, `test`, `ci`, `chore` and `refactor`, release nothing.
8. To force a version, add a `Release-As: x.y.z` footer to a commit in a package.
9. The release PR gets no CI. It is opened with `GITHUB_TOKEN`. `release.yml` runs lint, typecheck,
   test and build before it publishes.

To turn publishing on for the first time, see the header of `.github/workflows/release.yml`.

A published version cannot be replaced. Fix a broken release with a new patch version.
