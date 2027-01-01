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

`test/unit/synthetic-provider.test.ts` drives the fake OpenCode MCP boundary with `fixtures/beta/fake-provider.json` (fixture version 1, provenance `synthetic`):
deterministic model, endpoint and price comparison; per-alias private credit snapshots with no undeclared filter; one
approved bounded paid image operation counted once through a synthetic host-owned transport double; a denied commit
with no provider effect and a final refusal; a paid failure proven before dispatch that reports no charge; and an
ambiguous post-dispatch failure that keeps the uncertain outcome, refuses a duplicate replay and checks an explicit
`get-generation` lookup with a fixture-provided id. `test/unit/sources.test.ts` proves the five added free snapshot reads map their tools to bounded 64 KB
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

## Programmatic synthetic provider fixture

`test/conformance/synthetic-fixture.ts` exports `createFixture(factory = syntheticProviderFixture)` and the trusted default fixture `openRouterSyntheticFixture`. The fixture declares two synthetic aliases (`work` and `personal`) with distinct synthetic profiles and credentials, their initial credit and record state, positive inputs for every plugin method and all 31 OpenRouter MCP tools, and independent `expectedEffects` for the seven action commits and eight mutating raw MCP tools (including `send-feedback`, which is class `send` and does not spend). The adapter `callOpenRouterMcp` validates the account, server, tool and complete argument shape before dispatch, including nested URLs, routing providers, every admitted batch body field on each endpoint, base64 and owned records, preserves caller values including a raw `null` argument in the complete attempted-call trace, mutates only the active alias and records one effect only after the state transition.

`createFixture` captures the exact immutable reference before invoking the supplied factory. It calls the caller's factory exactly once with the frozen spec as its sole argument and never sends extra probing calls. It validates the complete public result before returning it: only the documented fields, `uncertain` absent, an unexpected field or symbol rejected, `options` and `mcpStatus` either both absent or both present with newer-kit controls defaulting to `{}`, and every nested public value an enumerable non-writable non-configurable own data property that is recursively plain and frozen; accessor properties are rejected without invoking their getters. Public identities, accounts, state, inputs, expected effects and optional controls must match the reference.

`test/fixture/synthetic-fixture.test.ts` records every call of the top-level factory spy without filtering, then proves the returned adapters in two separately loaded copies of the exact pinned distribution: a clean copy and an instrumented copy whose internal serialiser is exposed only in disposable scratch. It checks each copy has separate module state and trust, compares the observed serialised fixture with the immutable reference, proves the returned MCP callback and ask adapter are the independent original references with no fetch adapter, and exercises the actual callback and ask decisions. Caller-side negative controls hide substituted `mcp.call`, tools, `answerAsk` or a fetch adapter behind an apparently valid public result; the frozen original spec remains intact while the caller's observation rejects each substitution. The test then drives the factory's actual MCP callback through all 31 tools and both aliases with complete exact ordered boundary requests, independent read answers, full per-account state, sibling isolation and credit deltas. It proves malformed calls, foreign servers, wrong aliases, foreign generation and record ownership, malformed URLs, unknown routing providers, undeclared or wrongly typed batch fields and closed nested tool types, JSON schemas, tool choice, response format, response text and conversation fields, invalid batch bodies, invalid base64, missing models and extra arguments are refused on both aliases where applicable with complete requests, attempts and payloads and unchanged state and credit before mutation, and runs the byte-checked packed entry and connected registered raw routes for explicit decline, fresh correctly scoped approval, replay with zero second attempts and restart replay, including null payload preservation. `createFixture` forwards optional newer-kit `options` and `mcpStatus` controls only when supplied; the pinned factory ignores them.

Limitations: pinned plugin-contract 0.8.3 exposes `syntheticProviderFixture` but its conformance worker does not supply controlled MCP server status or wire the mock MCP backend into the plugin's `ctx.tool.list()` and `ctx.mcp.list()` path. The generic `plugin-kit check` and `runConformance` worker therefore cannot qualify the OpenRouter provider callbacks in this checkout; these tests prove the callback and registered routes directly and do not claim the generic worker or any external generic bridge passed them, nor any release qualification. The plugin declares no events source, so there is no cursor page, continuation or wrong-owner cursor case to prove. No live OpenRouter service, MCP server, credential or paid generation is used.

## Release replay evidence

`test/unit/packed-release.test.ts` packs the current HEAD, extracts the tarball and loads its `dist/index.js` through
`Plugin.define` with a counted deterministic provider double. The same test also loads the extracted package on the real
OpenCode 2.6.7 host. The double uses `fixtures/beta/fake-provider.json` version 1 with provenance `synthetic`; no
network, live provider, credential, paid call or real account is involved. It counts every request, every logical paid
submission, one simulated charge in whole microdollars and one generated object per accepted submission. The default
suite does not claim the packed HEAD bytes are the v0.0.11 release.

The public v0.0.11 release archive is verified separately with the fail-closed recipe in
`test/archive/released-archive.test.ts`, run with `OPENROUTER_RELEASE_ARCHIVE` pointing at the downloaded release
tarball. The recipe refuses to run when the archive is absent or its SHA-256 differs from the pinned
`2264a2df3e8f7efba3ab8965d8113a51d21516be09be193c0b301744f2d17036`; it extracts to an isolated temporary root, checks
the extracted `dist/index.js` SHA-256 `c5c56fd989f640b186eb9fdbac87fc20d254b16b959cf79760c62afc26cea567`, package
version `0.0.11` and 13 packaged files, then runs the same seven probes, message and batch restart probes, and the real
2.6.7 host load separately. The observed counts for one run on 30 December 2026 on the HEAD packed tarball, and repeated
on the verified v0.0.11 archive, are:

| Commit | Plan requests | Decline requests | Approved submissions | Approved charge (microdollars) | Approved objects | Replay or ambiguous replay delta |
|---|---|---|---|---|---|---|
| `commit_image` | 0 | 0 | 1 | 40000 | 1 | 0 |
| `commit_speech` | 0 | 0 | 1 | 21000 | 1 | 0 |
| `commit_video` | 0 | 0 | 1 | 350000 | 1 | 0 |
| `commit_transcription` | 0 | 0 | 1 | 6000 | 1 | 0 |
| `commit_message` | 0 | 0 | 1 | 750 | 1 | 0 |
| `commit_batch` | 0 | 0 | 1 | 12000 | 1 | 0 |
| `commit_decision` | 0 | 0 | 1 | 9000 | 1 | 0 |

For each method, planning and a declined commit make zero provider requests, create zero objects and record zero
charges. An approved commit makes one submission, one object and one charge, and its `output.usage.usd_micros` equals
that charge. Replaying a completed `planId` returns the first result without another request, submission, object or
charge. An ambiguous dropped reply keeps one accepted submission, object and charge, returns `UNAVAILABLE` without
disclosing an id, and refuses the same `planId` with `PLAN_USED` and explicit uncertainty. No caller-visible id can be
recovered from the plugin's own response: the persisted original id is checked only as an external observer of the
independently counted provider state, and the test does not read that state back as caller-accessible recovery. A new
approved operation gets a distinct plan and a distinct deterministic id.

A permission revoked after a preview is refused before dispatch with zero billable calls.

For a message and a batch, a child process accepts the request, writes the counted state and exits before the reply,
then a fresh process restarts from the same SQLite journal and the explicit isolated test data root shared by the named
workers. Replaying the original `planId` answers `PLAN_USED` with explicit uncertainty, the journal has no replacement
submission, and a new approved operation is distinct. The persisted original result or batch id is asserted from the
independently counted provider state as an external observer; it is not returned to the caller by an uncertain replay.
A completed message or batch replays its caller-visible stored result or batch id after a clean restart with one
submission and one charge. An over-budget preview (batch or audio) and an expired plan are refused before dispatch with
zero provider requests, objects or charges.

Independent existing evidence maps to the same probes:

| Probe | Existing evidence |
|---|---|
| Planning calls nothing | `test/unit/actions.test.ts` preview disclosure test; `test/unit/packed-release.test.ts`; `test/host/parity.test.ts` |
| Declining reaches no provider | `test/unit/synthetic-provider.test.ts` denied commit test; `test/unit/packed-release.test.ts`; `test/host/parity.test.ts`; `test/unit/policy.test.ts` |
| Approved commit once and replay | `test/unit/actions.test.ts` exact vendor input and register `act()` replay; `test/unit/synthetic-provider.test.ts`; `test/fixture/fixture.test.ts` grant replay cases |
| Dropped reply and uncertainty | `test/unit/synthetic-provider.test.ts` ambiguous paid failure and explicit test-id lookup; `test/unit/packed-release.test.ts` all seven preserve uncertainty, external-observer persisted identity and message/batch restart |
| Measured cost accounting | `test/unit/actions.test.ts` measured and omitted usage; `test/unit/packed-release.test.ts`; `test/fixture/fixture.test.ts` recorded usage |
| Over-limit, revoked or invalid plan | `test/unit/actions.test.ts` request budget, changed request or bound and signed-grant unknown-price refusal; `test/unit/packed-release.test.ts` over-budget, expired and revoked permission plan; `test/unit/synthetic-provider.test.ts` `PLAN_USED` duplicate |
| Packed artifact | `test/pack/pack.test.ts` tarball contents and `./server` install; `test/unit/packed-release.test.ts` current HEAD tarball and real-host load; `test/archive/released-archive.test.ts` pinned v0.0.11 archive recipe run separately; `test/host/parity.test.ts` real host plans and denies |

Remaining release limitations:

- The release report's `T1.synthetic-fixture` and the seven `T1.replay-safe` entries stay unproven in the CLI
  `plugin-kit check` report. The CLI cannot import a trusted `syntheticProviderFixture`, and its mock MCP backend is not
  exposed through the plugin's `ctx.tool.list` boundary. These probes are proved separately by
  `test/unit/packed-release.test.ts` and `test/host/parity.test.ts`, not by changing a gate or workflow.
- No live OpenRouter account, MCP server or paid provider operation is used. Every model, provider, id, cost and job is
  invented synthetic fixture data, so live provider behaviour, live pricing and final account billing are not claimed.
- A dropped reply or uncertain outcome is not reconciled automatically, and no caller-visible id can be recovered from
  the plugin's own response. Replay answers `PLAN_USED` with explicit uncertainty and returns no result or batch id; the
  accepted original id survives only in persisted provider state checked by an external observer. A caller must
  reconcile through `get-generation`, `get-batch` or `get-video` using an id from its own records or provider state
  before a new plan. Only a completed plan replay returns its stored result automatically.
- On stock OpenCode 2.6.7 there is no pricing or key-limit pre-read and no local USD ceiling. The tests exercise the
  declared request bound, plan expiry and journal replay safety, not OpenRouter's provider-side key spend limit.
- Fixture version 1 stores paid outputs for the `work` alias. The seven release probes run as `work`; the `personal`
  alias has an image fixture only.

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
