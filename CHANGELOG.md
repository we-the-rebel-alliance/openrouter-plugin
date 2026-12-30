# Changelog

## [0.0.12] - 2026-12-30

- **Unified allow-by-default documentation:** replaced every stale pre-v0.8.3 claim that a tool added later asks by
  default across the README, docs and skills. The docs now state that `options.access: "all"` allows non-denied methods
  by default, `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest
  `effect: "deny"` and explicit user OpenCode rules always apply.
- **Canonical README layout:** split `## Reference` into `## Capabilities` and `## Errors` in the standard ten-section
  order, with the generated blocks kept beside the manifest prose and the install pin at `#v0.0.12`.
- **Skills completeness:** verified all six snapshot sources (`credits`, `models`, `providers`, `keys`, `presets`,
  `batches`) and all seven spend actions are documented in `skills/`, with crisp frontmatter descriptions.

## [0.0.11] - 2026-12-30

- **Contract:** updates `@we-the-rebel-alliance/plugin-contract` to `v0.8.3` (`cccf84a31421717b335bde9f7d06bf86e5a863ec`)
  and rebuilds `dist/index.js`.
- **Allow-by-default permissions:** under `options.access: "all"` every non-denied method and pass-through tool runs
  without a forced prompt; `ask-changes` asks before every mutating method and pass-through tool, `read-only` denies
  mutating calls, and explicit user OpenCode rules, operator policies and `effect: "deny"` always apply. Removed the
  stale `effect: "ask"` declarations and the old forced-ask assumptions from the manifest, tests, fixtures, docs and
  skills.
- **Sources audit and additions:** audited all 31 declared OpenRouter MCP tools. Added five free 64 KB snapshot sources
  beside `openrouter.credits`: `openrouter.models` (`models` / `list-models`, public `table`),
  `openrouter.providers` (`providers` / `list-providers`, public `table`), `openrouter.keys` (`keys` /
  `get-current-key`, private one-row `table` of non-secret metadata, never a key secret or hash),
  `openrouter.presets` (`presets` / `list-presets`, private `list` capped at 50) and `openrouter.batches` (`batches` /
  `list-batches`, private `table`). Tables report `truncated`, `rowCount` and a `notice` when the 64 KB bound cuts rows.
  `probe` now accepts the optional source name and names it in its answer. No enumerable generations source was added
  because `get-generation` requires one id and no list tool exists; no key or preset management MCP tool exists, so no
  new preview-then-commit action was added beyond the seven paid actions.
- **Fixture, docs and tests:** records every snapshot and probe in `fixtures/conformance.json`, adds
  `test/unit/sources.test.ts`, refreshes the conformance, host, policy and repository-style tests, and updates the docs,
  README and all four skills for the new sources and permission model.

## 0.0.10 (2026-12-28)

- **OAuth redirects:** accepts camelCase `redirectUri`, `callbackPort` and `authServerMetadataUrl` in `options.oauth` and `options.accounts.<alias>.oauth` alongside legacy snake_case keys (refusing conflicting pairs with `OPTIONS_INVALID`).
- **Contract:** updates `plugin-contract` to `v0.8.1` (`ac788505`) and rebuilds `dist/index.js`.

## 0.0.0-beta.5 (2026-12-28)

- **Contract:** updates `plugin-contract` to `v0.0.0-beta.7` (`3a916c63`) and rebuilds `dist/index.js`.

## 0.0.0-beta.4 (2026-12-28)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.6, commit `c8fbd1b6d9af4bdb8459ef82f6979051c16aed23`.

## 0.0.0-beta.3 (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.3, commit `adf52f959f68bab604d8a28c457f7d60a1517986`.
- **Release workflow:** pins the shared release workflow to `we-the-rebel-alliance/.github` commit `676c58ee37ae4d3661ffca68150f37bfe84adabc`.

## 0.0.0-beta.2 (2026-12-27)

- Sign-in instructions name `/mcps` and `opencode mcp auth`.
- `status` includes retry guidance for a server that is still connecting and writes no account event for it.

## 0.0.0-beta.1 (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.2, commit `e6eb2d0715665d27fbe5f921171c5de224d2c3bd`.
- **Storage of previews:** the content of a preview is deleted from the local file when its commit ends, or at the next
  preview or start after its 15 minutes if nobody commits it. The answer of a successful commit stays for at least seven
  days, so a repeated commit gets the same answer and nothing runs twice.

## 0.0.0-beta (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.1, commit `db6f0b6c3d407022e0ec8527df9063589a33fc10`.
- **Beta host baseline 2.6.7.** OpenCode `2.6.7`, with `tested: []` pending stock binary evidence.
- **v2 beta migration.** Capabilities version 2, package version `0.0.0-beta`, OpenCode dev package pins `2.6.7`, and
  install line `github:we-the-rebel-alliance/openrouter-plugin#v0.0.0-beta`. The single source is private `work` with
  explicit operations and free cost; the seven actions declare combined `effects: ["spend"]`, `reversible: false` and
  titled nested form inputs.
- **Bounded spend disclosure and media output.** Every `plan_*` preview puts the exact vendor request, target, private
  payload fields, routing, unresolved price status (`{ kind: "unknown", unit: "calls", limit: 1, note }`) and request
  bound (or length unknown for `audio_url` transcription and unbounded batches) in public output, and its `commit_*`
  re-checks the same request, target and bound. Transcription accepts `audio_url` or bounded `audio_base64` with
  `format`. Batch accepts `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1/embeddings` and
  `/v1/audio/speech`, passes through extra body fields such as `temperature`, and refuses `model`, `models`, `provider`
  or `max_completion_tokens` overrides. On stock OpenCode 2.6.7, every typed commit runs once after the forced
  confirmation (no pricing or key-limit pre-read and no local host USD ceiling); a host-signed grant path stays strictly
  USD-bounded. Commit answers carry every returned id (`id`, `generation_id`, `job_id`, `batch_id`), any `https://`
  links and `file`/`image` parts, the 24-hour link validity note when stated, and `usage` when the provider reports
  exact `total_cost` in whole microdollars (omitting `usage`, never zero, when absent or unconvertible).
- **Host-managed sign-in and headless API key.** OpenCode's built-in MCP sign-in holds OAuth credentials, and a headless
  deployment may configure a static key through `accounts.<alias>.credential` or `apiKeyEnv`; the plugin passes it only
  to the host's remote MCP config with `oauth: false` and a Bearer header, never to tool input, an answer, status or log.
- **Proven non-dispatch versus uncertain paid outcome.** Provider errors carry whether dispatch was possible: missing
  executor, unreachable server or pre-dispatch cancellation says nothing was dispatched and no charge occurred; a
  post-dispatch failure reports an uncertain outcome (`UNAVAILABLE`) without retry, refuses a duplicate plan replay with
  `PLAN_USED`, and points recovery at `get-generation`, `get-batch` or `get-video`. Definite refusals keep their own
  code (`PERMISSION_DENIED`, `PLAN_INVALID`, ...).
- **Action-backed raw tools and no wildcard row.** The seven paid direct MCP rows carry `effect: "ask"` and ask every
  time through the shared MCP guard (the typed actions show more before the person decides), while a commit's fresh
  inner call id runs without a second question; `read-only` denies every non-read call. No `mcp:*` wildcard row is
  declared, so a tool added later asks by default. `send-feedback` asks at every level.
- **Synthetic beta fixtures and tests.** `fixtures/beta/` holds fake catalogue prices, per-account credits, the reviewed
  MCP expansion and neutral/alternate-brand screen cases; `test/unit/` covers fake model/endpoint/price comparison,
  private credit reads, approved bounded paid operations, `audio_url` transcription, extra batch fields, media links
  and parts, omitted usage without `total_cost`, denied escalation, proven non-dispatch, ambiguous completion recovery,
  asking raw tools and skill references. Also reuses the contract's `PROBE_SCHEMA` and refreshes the four skills.
- Pin `plugin-contract` `v0.0.0-beta`, commit `06404083bb6a9f201e05c95410afefcbee0ca570`, and widen the contract pin
  assertions to accept a prerelease tag.

## 0.0.9 (2026-12-21)

- **Seven typed spend actions.** `openrouter.image`, `openrouter.speech`, `openrouter.video`, `openrouter.transcription`,
  `openrouter.message`, `openrouter.batch` and `openrouter.decision` add `plan_<kind>` previews and `commit_<kind>`
  commits over the paid OpenRouter MCP tools, each with `effect: "spend"`. A preview is a read that calls nothing and
  answers the exact vendor input, the changes, the cost and the `planId`; a commit takes only `{ planId }`, resolves its
  account from the plan, re-validates the plan's own values, and runs the vendor's one tool once. The commits carry
  `effect: "ask"`, so a spend asks even at `access: "all"`.
- **One free source.** `openrouter.credits` reads the account's remaining credit as a `metric` snapshot through the free
  `get-credits` tool.
- **One bus event.** A commit emits `changed` for `openrouter.credits`, so a dashboard refreshes after a spend.
- `send-feedback` stays a pass-through `send` with `effect: "ask"`; it is not wrapped in a preview and a commit.

## 0.0.8 (2026-12-20)

- Export `presentation.v1.json` and the SVG and PNG icons for neutral and branded hosts.
- Pin `plugin-contract` `v0.10.0`, commit `2b82d278d07186852382fba26b51f974f3529466`.
- Check the connection metadata and exported artwork in the packed plugin.

## 0.0.5 (2026-12-19)

- **OpenCode 2.6.4 and contract pin (`v0.9.0`):** upgrades `@opencode/plugin` and `@opencode/sdk` to `2.6.4`, sets `host.opencode` to `>=2.5.1 <2.7.0` (`tested: ["2.6.4", "2.5.1"]`), and pins `@we-the-rebel-alliance/plugin-contract` (`plugin-contract` v0.9.0) at commit `d4a0d0db5b48e06d883555ab9fb39ba94e6c692a` over `git+https://`.

## 0.0.4 (2026-12-14)

Moves the plugin to OpenCode 2.5.1 and plugin-contract v0.6.0, enforces the ask-first rule for `send-feedback`, and
applies the repository standard in Decision 0058. No method, schema or action changes: the reads, the 31 OpenRouter MCP
tools and the four skills are the same.

- **OpenCode 2.5.1:** `@opencode/plugin` and `@opencode/sdk` move from 2.4.5 to 2.5.1, and
  `capabilities.plugin.host.tested` names `2.5.1`. The host range becomes `>=2.4.5 <2.6.0`, so a 2.4.5 install still
  starts and a 2.6.0 host is `HOST_UNTESTED`. The host suites boot the real 2.5.1 host, the conformance fixture and the
  status assertions follow, and CI installs the pushed commit on 2.5.1.
- **Multi-account reconciliation & plugin-contract v0.8.0:** bumps the contract pin to `v0.8.0`
  (`97fdf34a7deb0aebacf364b94174312a9ed41eff`), adds `accounts_list` (`accounts: "none"`) returning every configured
  alias with non-secret connection details and `active` state without mutating active credentials, attaches `revoke` on
  `openrouter-api-key` and per-alias disconnect event watching to clear only the disconnected alias.
- **plugin-contract v0.6.0:** the pin moves from `v0.5.0` to `v0.6.0`, commit
  `b3af392c48abf670a85706b13230af0db119d63e`, over `git+https://`. `register` receives `{ telemetry: { version } }`,
  and `dist/index.js` and `NOTICE` are rebuilt from the new release.
- **Traced account events:** `status` passes the call's `traceparent` and `tracestate` to
  `createAccountTelemetry().record`, so an `account.*@1` record continues the host's trace instead of starting a root
  one.
- **Feedback always asks (Decision 0060 Phase 0):** the `mcp:send-feedback` row keeps `effect: "ask"`, and a new policy
  test proves that the generated rules answer `ask` for every alias under `access: "all"`. OpenCode asks before the tool
  runs, so no agent can send feedback silently.
- **Decision 0058:** `LICENSE` names `we-the-rebel-alliance` as the copyright holder; the README carries the managed
  header; `AGENTS.md` carries the managed `## Organisation baseline` block within its 120-line budget; and the
  organisation's `CODEOWNERS` and `actionlint.yaml` replace the local copies. `ci.yml` calls the reusable plugin CI and
  the reusable repository check at `master`, with `opencode-version: "2.5.1"` and the `repo-check` job in `ci.needs`;
  `release.yml` pins the reusable plugin release to `df619fa03ec7fcd69cf0c415170edc204c6418b9`.
- **Version:** `package.json`, `package-lock.json`, the bundle, the conformance fixture and every install pin in the
  README and the docs name 0.0.4.

## 0.0.3 (2026-12-08)

Moves the plugin to OpenCode 2.4.5 and plugin-contract v0.4.3. It also ships the `v0.0.0` wave that master carried
unreleased: one tools-only connector over OpenRouter's hosted MCP server, named accounts, the access rules and four
skills.

- **OpenCode 2.4.5:** `@opencode/plugin` and `@opencode/sdk` move from 2.4.1 to 2.4.5, and
  `capabilities.plugin.host.tested` names `2.4.5`. The host range stays `>=2.4.1 <2.5.0`, so a 2.4.1 install still
  starts. CI sets `NODE_EXTRA_CA_CERTS` to the runner's CA bundle because the `boxd-public` runner intercepts TLS.
- **plugin-contract v0.4.3:** the pin moves from `v0.4.0` to `v0.4.3`, commit
  `a1c2ddc6f4337d061285081cb70a884ce8891f90`, over `git+https://`. That wave trusts RPC output schemas with `pattern`
  keywords (0.4.1), makes a declined change final (0.4.2, P0-4), names a commit `commit_<action>` (0.4.2, P1-3, a
  convention), keeps a `share_*` method that only previews as class `read` (0.4.3) and adds `AutomationApi.run` for
  2.4.5. `PERMISSION_DENIED` now states the refusal is final, and the generated tables write `none` in an empty cell
  instead of an em dash. The plugin declares no action, so its manifest is unchanged by the convention.
- **The `v0.0.0` wave, uncommitted to a release until now:** one MCP server per alias (`openrouter`, `openrouter-work`,
  `openrouter-personal`), each signed in through OpenCode's MCP OAuth with no credential of the plugin's own; all 31
  hosted tools classified, with seven that spend credit marked `effect: "ask"`; four skills; and self-hosted OpenMono
  and Inter with the MkDocs theme's font loader off.
- **The reusable workflows:** `reusable-plugin-ci.yml` and `reusable-plugin-release.yml` pin `.github` at
  `9845d9676dc7424f09171cec82ebefa97e77b88a`.
- **The version is read, not restated:** the status, manifest, telemetry and pack tests read `manifest.ts` or
  `package.json`, so the next bump changes one line.
- `package.json`, `package-lock.json`, the built `dist/index.js`, `NOTICE`, `fixtures/conformance.json` and this
  changelog name version 0.0.3.

## 0.0.0 (2026-12-06)

The plugin restarts at 0.0.0 on the plugins wave. It is one tools-only connector on plugin-contract v0.4.0: OpenRouter's
hosted MCP server at `https://mcp.openrouter.ai/mcp` owns the 31 tools and every credential, and the plugin adds named
accounts, the access rules, `status`, `probe`, four skills and this documentation.

- **The contract pin moves to the wave release.** `package.json` pins `@we-the-rebel-alliance/plugin-contract` at
  `v0.4.0` over `git+https://`, `package-lock.json` resolves commit `842ab9885458dc39c6264066802e19542062bbd2`, and
  `dist/index.js` is rebuilt from it. The plugin declares no action, so its manifest is unchanged and v0.4.0's additive
  action metadata adds no field.
- **One MCP server per alias.** `openrouter` is the default account, `openrouter-work` and `openrouter-personal` are two
  more, and each signs in through OpenCode's MCP OAuth. The plugin holds no credential of its own.
- **Every tool is classified.** The manifest names all 31 pass-through tools: 23 reads (two recipes ask), four writes
  that bill, and four sends. Seven tools spend the account's credit, and every billed or sending tool carries
  `effect: "ask"`; `mcp:*` is class `write` with `effect: "ask"`, so a tool OpenRouter adds later never runs unasked.
- **No actions or sources.** Contract decision D12 (`plugin-contract#74`) holds that a tools-only plugin over a vendor's
  MCP server declares no `sources` and no `actions`: `register` has no handler for an `mcp:` method, and the vendor owns
  the preview and commit. The write classes and `effect: "ask"` carry that meaning instead. A pass-through action shape
  waits on a plugin-contract release and the owner's word.
- **Self-hosted typefaces.** The documentation sets code in OpenMono 1.001 and text in Inter 4.1, both kept in
  `docs/fonts/` with their `OFL.txt` and a pinned `ATTRIBUTION.md`, and the MkDocs theme loads no face from another host.
- **Brand guard.** `scripts/check-brand.mjs` reads every tracked and untracked file and every path, and fails on one
  product name. The committed bundle carries the contract's exported sign-in brand twice until the contract stops
  exporting it, and the guard holds that count.
- **Release.** The release workflow calls `reusable-plugin-release.yml` at the organisation's reviewed commit, with
  `runner: boxd-public` and `contents: write`. The Release carries the tarball, `conformance.json` and bare-filename
  `SHA256SUMS`, and nothing is published to npm.
- **CI.** The reusable plugin CI runs the code gate, the docs build, actionlint and the OpenCode 2.4.1 install smoke
  test. Two local jobs prove the built site carries its faces and asks no font host, and that the brand guard fails on
  a planted name; `ci` needs both.
