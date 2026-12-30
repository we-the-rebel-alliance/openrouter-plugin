# Testing

The tests use Node 24's own test runner. `npm run check` runs the whole gate, and each suite also runs on its own.

## The suites

| Command | What it proves |
|---|---|
| `npm run lint` | `@biomejs/biome` finds no lint problem |
| `npm run typecheck` | the sources and tests typecheck under strict settings |
| `npm run bundle` | `dist/index.js` is rebuilt from `src/index.ts` with esbuild; the result is committed |
| `npm test` | the manifest, accounts, provider, probe, status, skills, fixture and real-host tests pass |
| `npm run test:pack` | the tarball's contents, and that its `./server` entry loads beside `@opencode/plugin` 2.6.7 |
| `plugin-kit check` | conformance T0 and T1, the generated doc files, the forbidden patterns and no bundled kit |
| `plugin-kit docs --check` | every generated doc section matches the manifest |

The unit tests are in `test/unit/`, the recorded conformance fixture is replayed in `test/fixture/`, and the built entry
is loaded in the embedded OpenCode 2.6.7 host in `test/host/`. The pack test is in `test/pack/`.

`test/unit/policy.test.ts`, `manifest.test.ts` and `mcp-expansion.test.ts` read the rules the manifest generates and prove
allow-by-default permissions under `access: "all"` (every non-denied method and pass-through tool runs), `ask-changes`
prompting for mutating and undeclared calls, `read-only` denying them, no stale `effect: "ask"` on any method, manifest
`effect: "deny"` and explicit user OpenCode rules always applying, and an undeclared tool following the access level
through the shared MCP guard.

`test/unit/synthetic-provider.test.ts` drives the fake OpenCode MCP boundary with `fixtures/beta/fake-provider.json`:
deterministic model, endpoint and price comparison; per-alias private credit snapshots with no undeclared filter; one
approved bounded paid image operation counted once through a synthetic host-owned transport double; a denied commit
with no provider effect and a final refusal; a paid failure proven before dispatch that reports no charge; and an
ambiguous post-dispatch failure that keeps the uncertain outcome, refuses a duplicate replay and recovers through
`get-generation`. `test/unit/sources.test.ts` proves the five added free snapshot reads map their tools to bounded 64 KB
tables or lists, cut a large catalogue honestly with `truncated`, `rowCount` and a `notice`, and never copy a key secret
or hash. `test/unit/actions.test.ts` proves each preview discloses its exact request, target, private payload fields,
routing, request bound (or length unknown for `audio_url` transcription and unbounded batches) and unresolved price
status, that commit refuses a changed request or bound, that batch bodies cannot override the model, provider or token
bound field while passing through extra fields such as `temperature`, that commits run once on stock OpenCode under their
plan binding with no pricing or key-limit pre-read (asking freshly under `ask-changes`), and that `usage` is included
when `total_cost` is exact while absent or unconvertible cost still returns the answer, ids, links and parts without
`usage`. The decision action has its own validation and fixture recording.
`test/unit/provider.test.ts` proves the stock host runs a paid commit through its fresh inner call id while the shared
guard asks on a direct raw call under `ask-changes` and allows it under `all`. `test/unit/accounts.test.ts` proves host-configured static API-key auth passes only to
the MCP server config and never into registration metadata. `test/unit/presentation-screens.test.ts` renders the neutral
and alternate-brand screen cases from `fixtures/beta/screens.json`, including requested versus verified scopes and the
wrong-account observation. All fixtures are synthetic and use no live provider, credential or real account.

## Beta limits and joins

- The provider tests use the fake OpenCode MCP boundary and synthetic fixture data in `fixtures/beta/`; they are not a
  live OpenRouter compatibility recording and make no claim about real OAuth or provider responses or live pricing key
  semantics. The bound in a preview is a request bound in tokens, characters, seconds, bytes, images or requests (or
  length unknown), with an explicit unresolved USD price status; no plugin test claims a hard dollar cap or a hardcoded
  price. On stock OpenCode 2.6.7, paid commits run once under their plan binding with no pricing or key-limit pre-read
  and no local host USD ceiling; a host-signed grant path stays strictly USD-bounded.
- `host.tested` stays empty and `host.opencode` is exact `2.6.7`. Another OpenCode release is not refused: the plugin
  starts and `status` reports it as untested; only a missing host function refuses, and names it.
- The plugin relies on the contract's `register` for single-use plan consumption, replay of a completed result and
  `PLAN_USED` on an ambiguous failure. This repository has no durable grant store of its own, grants itself no
  permission, and does not retry a failed paid call.
- A wrapped spend commit emits `changed` for `openrouter.credits`; a direct pass-through vendor call does not emit the
  plugin's bus event, so balance readers pull the snapshot for exact state.
- `v0.0.12` is a release for OpenCode 2.6.7.

## The committed bundle

`dist/index.js` is committed because a git dependency with a build script cannot be prepared inside OpenCode 2.6.7.
`npm run bundle` rebuilds it, and CI runs `npm run bundle && git diff --exit-code dist/` to fail when the committed
bundle is stale. Run `npm run bundle` before `npm run test:pack` or the host tests on their own, because both read
`dist/`.

## A new capability

A new method starts in `package.json` `capabilities`, then its handler if the plugin owns it, then its tests, then
`plugin-kit docs`, then `plugin-kit check`. An OpenRouter tool is declared as an `mcp:<tool>` row and has no handler.
Every capability has tests, including its negative cases. [CONTRIBUTING.md](https://github.com/we-the-rebel-alliance/openrouter-plugin/blob/master/CONTRIBUTING.md)
has the full rule.
