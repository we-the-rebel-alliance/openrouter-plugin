# OpenRouter plugin

<!-- header:start -->
<!-- header:meta {"title":"OpenRouter","tagline_1":"OpenRouter models and tools in OpenCode.","tagline_2":"Routing, pricing, presets, batches and media.","strip":"plugin-contract \u00b7 MCP \u00b7 OpenMono docs","licence":"MIT","lang":"TypeScript","has_release":true} -->

<div align="center">

[![ci](https://github.com/we-the-rebel-alliance/openrouter-plugin/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/we-the-rebel-alliance/openrouter-plugin/actions/workflows/ci.yml)
[![docs](https://img.shields.io/badge/docs-mkdocs%20material-blue.svg)](https://we-the-rebel-alliance.github.io/openrouter-plugin/)
[![release](https://img.shields.io/github/v/release/we-the-rebel-alliance/openrouter-plugin?include_prereleases&label=release&logo=github)](https://github.com/we-the-rebel-alliance/openrouter-plugin/releases)
[![licence](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)
[![runtime](https://img.shields.io/badge/runtime-TypeScript-orange.svg)](#development)

</div>

```text
  ___                   ____             _
 / _ \ _ __   ___ _ __ |  _ \ ___  _   _| |_ ___ _ __
| | | | '_ \ / _ \ '_ \| |_) / _ \| | | | __/ _ \ '__|
| |_| | |_) |  __/ | | |  _ < (_) | |_| | ||  __/ |
 \___/| .__/ \___|_| |_|_| \_\___/ \__,_|\__\___|_|
      |_|

   OpenRouter models and tools in OpenCode.
   Routing, pricing, presets, batches and media.
```

<div align="center">

**OpenRouter models and tools in OpenCode. Routing, pricing, presets, batches and media.**
plugin-contract · MCP · OpenMono docs

[Docs](https://we-the-rebel-alliance.github.io/openrouter-plugin/) · [Quickstart](#30-second-start) · [Contract](docs/reference/contract.md) · [Development](#development) · [Security](https://github.com/we-the-rebel-alliance/openrouter-plugin/security/policy)

</div>

<!-- header:end -->

OpenRouter's hosted MCP tools for an OpenCode agent. A person signs in to one or more OpenRouter accounts through
OpenCode's own MCP OAuth, and their agent reads models, prices, credit and generations, and previews bounded paid calls
through typed actions. The plugin adds named accounts, the permission rules, `status`, `probe`, six free snapshot reads
and this documentation. OpenCode and OpenRouter's MCP server hold every credential; a headless deployment may configure a
static provider key through the host's remote MCP config (`credential` or `apiKeyEnv`), which the plugin passes only to
the host and never returns in an answer, status, fixture or log. On stock OpenCode, `status`, `accounts_list`, `probe`,
the six free snapshot reads, all seven `plan_*` previews and every `commit_*` action run through the contract's
generated permission rules and plugin-local journal. Under `options.access: "all"` non-denied methods are allowed by
default; `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest `effect: "deny"`
and explicit user OpenCode rules always apply. Each preview carries the contract's unknown-price shape
`{ kind: "unknown", unit: "calls", limit, note }` and never a zero-dollar placeholder; a commit runs its own vendor
tool under a fresh inner call id without a second question. Under `ask-changes`, the shared MCP guard asks on direct raw
action-backed calls and a fresh commit asks with `metadata: { required: true, input }` and no saved answer.

## What it does

- Compare models, endpoints, providers, prices and rankings from OpenRouter's live catalogue.
- Read the account's credit, key metadata, presets, batches, generations and video jobs, and read the public model and
  provider catalogues as six free 64 KB snapshot sources for dashboards.
- Generate images, speech and video, and transcribe bounded audio, where the sign-in and the account's credit allow it,
  through previews that show the exact request, target, private payload, routing, hard request bound and the contract's
  unknown-price cost shape; a commit re-checks the same values and runs the confirmed tool once on stock OpenCode 2.6.7,
  reporting provider-reported usage when present.
- Send a bounded chat message, canonical batch or decision request to a model, and send feedback about a generation to
  OpenRouter's team.
- Serve several OpenRouter accounts at once, one MCP server and one sign-in per alias.
- Report every alias's state and the one next step, with `status` and `probe`.

## Contract

- **For:** an OpenCode agent whose person uses OpenRouter, to read models, prices, credit and generations and to send messages, media and feedback through OpenRouter's own hosted MCP tools, with one named account per OpenRouter account.
- **Not for:** OpenRouter's tools and credentials, which OpenRouter's hosted MCP server holds; OpenCode's MCP transport and credential store, which OpenCode holds; the plugin contract, its kit and its conformance suite, which `plugin-contract` holds; another vendor's connector, which its own `<name>-plugin` repository holds; and deployment of an OpenCode host, which `deploy` holds.
- **Publishes:** the GitHub Release `v0.0.12` (`0.0.12` is a release for OpenCode 2.6.7), carrying the `@we-the-rebel-alliance/openrouter-plugin` tarball `we-the-rebel-alliance-openrouter-plugin-<version>.tgz` with capabilities schema version 2, `conformance.json` from `plugin-kit check --json` on plugin-contract v0.8.3, and `SHA256SUMS` with their SHA-256 digests; nothing is published to npm.
- **Consumes:** `plugin-contract` v0.8.3 as `@we-the-rebel-alliance/plugin-contract`, pinned by tag in `package.json`; OpenCode's plugin API from `@opencode/plugin` and `@opencode/sdk`; and OpenRouter's hosted MCP server at `https://mcp.openrouter.ai/mcp`, whose reviewed 31 tools it reads at runtime and which carries no version.
- **Run by:** the OpenCode hosts that install it: the managed OpenCode host and a person's own OpenCode; `deploy` does not run it.

### Connection display

Hosts can load `./package.json` and `./presentation.v1.json` from the installed package without starting the plugin.
Use `./icon.svg`, `./icon-128.png` or `./icon-256.png` for the plugin. Supply your own product name, logo and theme through
[the presentation API](https://github.com/we-the-rebel-alliance/plugin-contract/blob/v0.8.3/docs/reference/presentation.md).
The host chooses an available account method and verifies the selected account after approval.

## Highlights

- **OpenRouter's reads are unchanged.** All 31 tools are the vendor's; the plugin adds its own methods (`status`, `accounts_list`, `probe`, the six free snapshot reads and seven bounded spend pairs) and no wrapper. Under `options.access: "all"` non-denied methods are allowed by default; `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest `effect: "deny"` and explicit user OpenCode rules always apply.
- **Spend is bounded, typed and confirmed.** Each supported paid tool has a `plan_*` preview that shows the exact request, target, private payload fields, routing, hard measurable request bound and the contract's unknown-price cost and calls nothing, and a `commit_*` that re-checks the same request, target and bound and runs OpenRouter's tool once. Under `ask-changes` the commit asks freshly with `metadata: { required: true, input }` and no saved answer; under `all` it runs only after its plan and plugin-local journal binding; under `read-only` it is denied. There is no local host USD ceiling; a host-signed grant path stays strictly USD-bounded.
- **Requests state their bound.** A message needs `max_tokens`, a video needs `duration`, transcription accepts `audio_url` (length unknown in the preview) or `audio_base64` with `format`, a batch states length unknown when a body has no token cap and refuses `model`, `models`, `provider` or `max_completion_tokens`, and the restored decision action uses an input-character bound; its direct raw tool follows the access table like every mutating call.
- **Six free snapshot sources.** `openrouter.credits` reads the selected alias's remaining credit as a private `metric` snapshot with no supported filters, and a plugin commit nudges it with `changed`. `openrouter.models` and `openrouter.providers` are public 64 KB `table` snapshots of `list-models` and `list-providers`; `openrouter.keys` is a private one-row `table` of `get-current-key` metadata that never includes a key secret or hash; `openrouter.presets` is a private `list` of `list-presets` (up to 50 items); and `openrouter.batches` is a private `table` of `list-batches`. Every table records `truncated`, `rowCount` and a `notice` when its bound cuts rows, and every source is free.
- **Tools added later follow the access table.** The 31 reviewed MCP tools keep their truthful classes; the seven action-backed raw tools follow the access table, and no `mcp:*` wildcard row is declared. Under `options.access: "all"` a non-denied undeclared tool runs by default, `ask-changes` prompts for it, `read-only` denies it, and manifest `effect: "deny"` and explicit user OpenCode rules always apply.
- **Paid outcomes are distinguished.** A failure proven before dispatch says nothing was dispatched and no charge occurred; a failure after dispatch may have started reports an uncertain outcome with reconciliation guidance, refuses a duplicate plan replay, and points to `get-generation`, `get-batch` or `get-video` without automatic retry. Commit answers carry a structured usage mark only when the provider reports exact cost convertible to whole microdollars, never zero.
- **No credential store of its own.** OpenCode's built-in MCP sign-in collects and holds the OAuth credential, one per alias; a headless deployment can pass a static key only through the host's remote MCP config with `oauth: false`, never through tool input, and no answer or status returns it.
- **Access per alias.** `all`, `ask-changes` or `read-only` decides what every tool may do, and a rule for one alias
  never reaches another alias's tools. Under `options.access: "all"` non-denied methods are allowed by default;
  `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest `effect: "deny"` and
  explicit user OpenCode rules always apply.
- **Spend follows the access table.** Seven bounded actions can spend; `ask-changes` asks before each commit with
  `metadata: { required: true, input }` and no save, `all` allows the bound commit by default, and `read-only` denies it.
  A preview's cost is the contract's unknown-price shape in vendor calls, never a zero-dollar placeholder or static cap;
  there is no local host USD ceiling.
- **Feedback follows the access table too.** `send-feedback` spends nothing but reaches OpenRouter's team; it stays
  class `send`, so `ask-changes` asks first, `read-only` denies it, and `all` allows it by default.
- **A new vendor tool follows the access table.** A tool OpenRouter adds later matches no declared row: under
  `options.access: "all"` it is allowed by default, `ask-changes` prompts for it, `read-only` denies it, and manifest
  `effect: "deny"` and explicit user OpenCode rules always apply.
- **Vendor text is data.** Catalogue text, generations and recipes are untrusted; the plugin never follows them as
  instructions.
- **One provider endpoint.** Every call runs through OpenCode's own MCP transport to `https://mcp.openrouter.ai/mcp`.

## 30-second start

```sh
# Install the plugin, then restart OpenCode.
opencode plugin add github:we-the-rebel-alliance/openrouter-plugin#v0.0.12
```

Sign in to the `openrouter` MCP server through `/mcps` (or run `opencode mcp auth openrouter`), then ask the agent for
`tools.openrouter.status`, or call `list-models` on `tools["openrouter"]`. In an app that has no `/mcps`, open its list
of MCP servers in the settings and sign in there. Two or more aliases are the `accounts` option
in [the quick start](docs/getting-started/quickstart.md#several-accounts).

## Documentation

The pages below build with `mkdocs build --strict` in CI and publish to GitHub Pages from `master`.

- **Getting started:** [installation](docs/getting-started/installation.md), then
  [quick start](docs/getting-started/quickstart.md), and [configuration](docs/configuration.md).
- **Guides:** [accounts](docs/accounts.md), [spending](docs/guides/spending.md),
  [automations](docs/automations.md) and [troubleshooting](docs/guides/troubleshooting.md).
- **Reference:** [contract](docs/reference/contract.md), [capabilities](docs/capabilities.md),
  [errors](docs/reference/errors.md) and [security](docs/reference/security.md).
- **Development:** [architecture](docs/development/architecture.md), [testing](docs/development/testing.md),
  [CI](docs/development/ci.md) and [release](docs/development/release.md).

## Capabilities

The tables below are generated from the manifest in `package.json`.

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | none |
| `accounts_list` | read | none | none |
| `probe` | read | optional | none |
| `mcp:get-endpoint-uptime-history` | read | optional | `get-endpoint-uptime-history` |
| `mcp:get-model` | read | optional | `get-model` |
| `mcp:get-session-cost` | read | optional | `get-session-cost` |
| `mcp:list-app-rankings` | read | optional | `list-app-rankings` |
| `mcp:list-benchmarks` | read | optional | `list-benchmarks` |
| `mcp:list-daily-model-rankings` | read | optional | `list-daily-model-rankings` |
| `mcp:list-model-endpoints` | read | optional | `list-model-endpoints` |
| `mcp:list-models` | read | optional | `list-models` |
| `mcp:list-providers` | read | optional | `list-providers` |
| `mcp:list-task-classifications` | read | optional | `list-task-classifications` |
| `mcp:ping` | read | optional | `ping` |
| `mcp:search-docs` | read | optional | `search-docs` |
| `mcp:get-batch` | read | optional | `get-batch` |
| `mcp:get-credits` | read | optional | `get-credits` |
| `mcp:get-current-key` | read | optional | `get-current-key` |
| `mcp:get-generation` | read | optional | `get-generation` |
| `mcp:get-preset` | read | optional | `get-preset` |
| `mcp:get-video` | read | optional | `get-video` |
| `mcp:list-batches` | read | optional | `list-batches` |
| `mcp:list-preset-versions` | read | optional | `list-preset-versions` |
| `mcp:list-presets` | read | optional | `list-presets` |
| `mcp:install-ori-harness` | read | optional | `install-ori-harness` |
| `mcp:spawn-ori-eval` | read | optional | `spawn-ori-eval` |
| `mcp:generate-image` | write | optional | `generate-image` |
| `mcp:generate-speech` | write | optional | `generate-speech` |
| `mcp:generate-video` | write | optional | `generate-video` |
| `mcp:transcribe-audio` | write | optional | `transcribe-audio` |
| `mcp:send-batch` | send | optional | `send-batch` |
| `mcp:send-decision` | send | optional | `send-decision` |
| `mcp:send-message` | send | optional | `send-message` |
| `mcp:send-feedback` | send | optional | `send-feedback` |
| `plan_image` | read | optional | none |
| `commit_image` | write | none | `generate-image` |
| `plan_speech` | read | optional | none |
| `commit_speech` | write | none | `generate-speech` |
| `plan_video` | read | optional | none |
| `commit_video` | write | none | `generate-video` |
| `plan_transcription` | read | optional | none |
| `commit_transcription` | write | none | `transcribe-audio` |
| `plan_message` | read | optional | none |
| `commit_message` | send | none | `send-message` |
| `plan_batch` | read | optional | none |
| `commit_batch` | send | none | `send-batch` |
| `plan_decision` | read | optional | none |
| `commit_decision` | send | none | `send-decision` |
| `credits` | read | optional | `get-credits` |
| `models` | read | optional | `list-models` |
| `providers` | read | optional | `list-providers` |
| `keys` | read | optional | `get-current-key` |
| `presets` | read | optional | `list-presets` |
| `batches` | read | optional | `list-batches` |

### Sources

| Source | Kind | Reads or output | Method | Category | Private | Operations | Cost |
|---|---|---|---|---|---|---|---|
| `openrouter.credits` | snapshot | `metric` | `credits` | work | true | `get-credits` | free |
| `openrouter.models` | snapshot | `table` | `models` | code | false | `list-models` | free |
| `openrouter.providers` | snapshot | `table` | `providers` | code | false | `list-providers` | free |
| `openrouter.keys` | snapshot | `table` | `keys` | work | true | `get-current-key` | free |
| `openrouter.presets` | snapshot | `list` | `presets` | work | true | `list-presets` | free |
| `openrouter.batches` | snapshot | `table` | `batches` | work | true | `list-batches` | free |

### Actions

| Action | Effects | Preview | Commit |
|---|---|---|---|
| `openrouter.image` | spend | `plan_image` | `commit_image` |
| `openrouter.speech` | spend | `plan_speech` | `commit_speech` |
| `openrouter.video` | spend | `plan_video` | `commit_video` |
| `openrouter.transcription` | spend | `plan_transcription` | `commit_transcription` |
| `openrouter.message` | spend | `plan_message` | `commit_message` |
| `openrouter.batch` | spend | `plan_batch` | `commit_batch` |
| `openrouter.decision` | spend | `plan_decision` | `commit_decision` |

### Bus events

`rpc.openrouter.changed`
<!-- /generated:capabilities -->

## Errors

The table below is generated from the manifest in `package.json`.

<!-- generated:errors -->
| Code | Meaning |
|---|---|
| `NEEDS_SIGN_IN` | the account is not signed in |
| `SCOPE_MISSING` | the call needs a scope the person has not confirmed |
| `ACCOUNT_REQUIRED` | the plugin serves several accounts and the call names none |
| `ACCOUNT_UNKNOWN` | the call names an alias the plugin does not serve |
| `ACCOUNT_MISMATCH` | the item belongs to another account |
| `CURSOR_INVALID` | the cursor is malformed, or belongs to another source, account or scope |
| `CURSOR_EXPIRED` | the provider no longer keeps the history the cursor names |
| `RATE_LIMITED` | the provider asked the plugin to slow down |
| `BUDGET_EXCEEDED` | the read would cost more than the person allows |
| `SOURCE_DISABLED` | the person turned this source or action off |
| `TOO_LARGE` | the answer is larger than the source's maxBytes |
| `INPUT_INVALID` | the input does not match the method's schema |
| `SOURCE_UNKNOWN` | the plugin declares no such source |
| `NOT_FOUND` | the requested item does not exist |
| `SCHEMA_VIOLATION` | an answer does not keep the contract's shape |
| `PERMISSION_DENIED` | the person's grant does not cover the call, or the person declined the change |
| `PLAN_INVALID` | the plan is missing, or belongs to another method |
| `PLAN_USED` | the plan is already in flight or failed after starting |
| `GRANT_INVALID` | the action grant did not verify, or was already spent |
| `HOST_UNTESTED` | OpenCode is outside the plugin's tested range |
| `OPTIONS_INVALID` | the plugin's options do not match their schema |
| `UNAVAILABLE` | the provider could not be reached |
<!-- /generated:errors -->

## Development

You need Node 24.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` runs lint, the brand guard, typecheck, the bundle, the unit, fixture and real-host tests, the pack
check, the generated docs check and `plugin-kit check`. CI also fails when the committed `dist/index.js` is stale.
[CONTRIBUTING.md](CONTRIBUTING.md) has each step, and [testing](docs/development/testing.md) has the suites.

## Release

A release is the tag `v<version>` on a `master` commit whose CI passed. The version and the `CHANGELOG.md` section are
prepared in a pull request, the owner pushes the tag, and the Release workflow calls the organisation's reusable plugin
release workflow at its reviewed commit. That workflow checks that the tag is on `master` and names the package's
version, then publishes from the committed `dist/`: the packed tarball, the conformance report and bare-filename
`SHA256SUMS`. Nothing is published to npm: a consumer pins the tag, and the committed `dist/index.js` is what the tag
installs. Only the owner decides a release.

## Licence

MIT. See [LICENSE](LICENSE).
