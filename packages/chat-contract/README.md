# Chat turn contract

The contract for one chat's turns: the routes, the stream events, the turn states and the error
shape that every chat backend serves. The shared chat UI and every backend follow it. This package holds the schema, a conformance suite that any backend runs against
itself, and a reference stub. It is published as `@shadowsongs-hub/chat-contract`.

## Files

| Path | What |
|---|---|
| `chat-turn.openapi.json` | The contract: OpenAPI 3.1, `info.version` is the schema version. Exported as `@shadowsongs-hub/chat-contract/chat-turn.openapi.json` |
| `src/conformance/` | The suite: `run.ts` (`runConformance`, exported as `@shadowsongs-hub/chat-contract/conformance`) and `cli.ts` (the `chat-conformance` bin) |
| `src/stub/server.ts` | A reference backend in memory, using Node only. The suite passes against it. Not published |

## Version rule

`info.version` is the schema version, now `1.8.0`. A breaking change bumps the major version.
`1.8.0` adds the optional `inputText` on `tool`, and the optional `inputText`, `resultText` and `resultChars` on `tool_result`: short, already-redacted previews of the tool call and its result. A backend that never sends them stays valid.
`1.7.0` adds the optional `commitSha` on `done`: the commit the run produced. A backend that never sends it stays valid.
`1.6.0` adds the `idle` compact trigger: the backend compacted an idle session before its prompt
cache expired. A backend that never sends `idle` stays valid.
`1.5.0` adds the `compact` stream event, sent when the session is compacted. A backend that sends no
`compact` event stays valid.
`1.4.0` lets `sendTurn` take `multipart/form-data` with up to 4 images. A backend that takes only
JSON stays valid, and answers a multipart body with 400 `invalid_request`.
`ChatState` takes an optional `total` with `model`, `costUsd` and the optional `effort` and
`tokens`. A backend that sends no `total` stays valid.
Adding an optional field or a new error code is a minor change.

## Pin a commit and run the suite

The contract is published from this repo, on `main` of `shadowsongs-hub/ui`. A backend pins a
commit, reads `packages/chat-contract/chat-turn.openapi.json` at that commit, and runs the suite from a clone at
that commit:

```bash
git clone https://github.com/shadowsongs-hub/ui && cd ui && git checkout <sha>
corepack pnpm install --frozen-lockfile
corepack pnpm conformance --url http://localhost:8000/api/chat-turns [--restart-cmd "<command>"] [--settle-timeout-ms 10000]
```

`--url` is the base URL the backend serves the routes under. The paths in the contract are
relative to it.

### Run from the package

The same suite ships as `@shadowsongs-hub/chat-contract` on npmjs.org. Run it with `npx`:

```bash
npx -y -p @shadowsongs-hub/chat-contract@0.19.0 chat-conformance --url http://localhost:8000/api/chat-turns # x-release-please-version
```

A TypeScript backend test can call the runner directly:

```ts
import { runConformance } from "@shadowsongs-hub/chat-contract/conformance";

const results = await runConformance({ baseUrl: "http://localhost:8000/api/chat-turns" });
```

The package and the clone run the same checks. Use the version the backend pins.

The CLI prints the schema version, then one line per check, and exits:

- `0`: no check failed. Skipped checks do not change the exit code.
- `1`: a check failed.
- `2`: bad arguments, or no `--url`.

The checks are `start`, `send-and-stream`, `tool`, `turn-in-progress`, `stop`, `reattach`,
`replay-ended`, `fail`, `retry`, `action-apply`, `action-deny`, `read-chat`, `errors`, `attachments`
and `restart`. Every response and stream line is validated against the schema. Every request must
answer within 1 s, and a slower one fails its check.

### The attachments check

`attachments` sends a multipart message with four images, one of each type, and checks that the
backend accepts it. It then checks that a fifth image, a `text/plain` part, an image one byte over
10485760 bytes and an empty message each answer 400 `invalid_request`. The check is off by default
and reports `skip`. Pass `--attachments` to run it. It sends a 10 MB image, so run it against a
local backend. A remote backend over a slow link can break the 1 s rule.

### The restart check

`restart` needs a way to restart the backend under test. Pass `--restart-cmd "<command>"`. The
command runs through the shell while a `running` turn streams. Then the suite polls
`GET /chats/{chatId}` until it answers, up to `--settle-timeout-ms`. Without the flag, `restart` is
`skip`.

`--settle-timeout-ms` (default 10000) bounds how long the suite waits for slow work: a stop to end
and a restarted server to answer. It is not the 1 s rule.

`--attachments` (no value) turns on the `attachments` check. `--attachments=<value>` is a usage error.

## Scenario messages

The suite drives a real agent through scripted scenarios. A real agent is not deterministic, so
stop, actions, failures and retries are tested against these messages. The backend under test must
serve them in its conformance mode:

| Message | Events |
|---|---|
| `conformance:reply` | `meta`, one or more `text`, `done` with `isError: false` |
| `conformance:tool` | `meta`, `tool`, `tool_result` with the same `id`, `done` with `isError: false` |
| `conformance:slow` | `meta`, then a `text` at least every 500 ms for at least 5 s, then `done`. Stop ends it early with `error` code `aborted` |
| `conformance:action` | `meta`, `action`. After apply: `action_result` with `apply`, `text`, `done`. After deny: `action_result` with `deny`, `done` |
| `conformance:fail` | `meta`, `error` with code `exit` |

Any other message gets the `reply` events.

The backend turns its conformance mode on however it likes, for example with an environment
variable in its own tests. **The conformance mode must be off in production.** The contract cannot
enforce this. A backend that serves the scenarios to real users lets any user script its replies.

## Run the stub

The suite's own tests run it against the stub. To try the suite by hand:

```bash
corepack pnpm exec tsx -e "import('./packages/chat-contract/src/stub/server.ts').then(m => m.startStub({ port: 8765 })).then(s => console.log(s.url))"
corepack pnpm conformance --url http://127.0.0.1:8765
```

## Test the suite

`corepack pnpm exec vitest run packages/chat-contract` runs the schema tests, the stub tests, the suite against the
stub and against stub faults, and the CLI. Each listed fault makes at least one named check fail. The table lists
the checks the tests assert, not every check that fails:

| Fault | Checks the tests assert fail |
|---|---|
| `slowRoute` | `read-chat` (the 1 s rule) |
| `detailErrorShape` | `errors` |
| `noTerminalEvent` | `send-and-stream` |
| `stopIgnored` | `stop` |
| `noReplay` | `reattach`, `replay-ended` |
| `partialReplay` | `replay-ended` |
| `badScenarioEvents` | `send-and-stream`, `tool` |
| `shortSlow` | `reattach` |
| `slowMetaLate` | `stop`, `reattach` |
| `dropActionEvent` | `action-apply`, `action-deny` |
| `bufferedSlow` | `reattach` |
| `actionResultFirst` | `action-apply`, `action-deny` |
| `denyTextBeforeDone` | `action-deny` |
| `toolResultFirst` | `tool` |
| `acceptAnyAttachment` | `attachments` |

`conflictBeforeValidation` is not a breach. The contract does not order the 409 and 400 answers,
so `errors` passes and no check fails.
