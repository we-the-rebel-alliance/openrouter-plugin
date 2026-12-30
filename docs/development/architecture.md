# Architecture

## Layers

| Layer | Files | Does |
|---|---|---|
| Entry | `src/index.ts` | `Plugin.define({ id, setup })`, `assertHost`, the account wiring and one `register` call |
| Manifest | `src/manifest.ts` | reads `package.json` `capabilities` and checks it with the contract's validator |
| Accounts | `src/accounts.ts` | one OpenRouter MCP server per alias, through the contract's `accounts` module, with OAuth or host-configured static API-key auth |
| Provider | `src/provider/mcp.ts` | the one MCP URL, the per-alias server config, and the live `ctx.mcp.list()` read |
| Handlers | `src/handlers/` | one handler per method the plugin owns: `status`, `accounts_list`, `probe`, `credits`, `models`, `providers`, `keys`, `presets`, `batches` and the seven bounded spend pairs |
| Skills | `src/skills.ts` | parses `skills/<name>/SKILL.md` front matter as YAML; `setup` registers them with `registerSkills` |

The entry is deliberately thin. `register` from the contract wires doors 1 to 3: one agent tool per non-MCP method in the
`openrouter` namespace, the same methods in Code Mode, one RPC registration under `openrouter`, the permission gate for
its own methods, and the access rules inserted into every agent. This repository never calls `ctx.tool`, `ctx.rpc` or
`ctx.permission` itself.

## The call path

1. OpenCode loads `dist/index.js` through the package's `./server` export and calls `setup(ctx)`.
2. `assertHost` checks the required host APIs and starts on any OpenCode version. A release other than `2.6.7` is
   reported as untested in `status`; only a missing host function refuses, and names it. `allowUntestedHost` is accepted
   and has no effect.
3. `src/accounts.ts` adds one MCP server per alias through `ctx.mcp.transform`, named `openrouter` or
   `openrouter-<alias>`, with OpenCode-managed OAuth and optional redirect/metadata overrides, or a host-configured
   static Bearer header with `oauth: false` from `accounts.<alias>.credential` / `apiKeyEnv` for headless auth. The stock
   2.6.7 remote MCP config supports both shapes; no custom auth method is defined and no key enters tool input, an
   answer, status or log. The server config carries no display field: OpenCode's MCP config has none, so `probe`
   supplies the label.
4. `register` checks the handler table against `capabilities.methods`, resolves the accounts from the options, generates
   the access rules into every agent, and registers the plugin's own methods.
5. OpenRouter's 31 tools are not registered here at all. The manifest declares each as an `mcp:<tool>` row so the access
   rules cover it; OpenCode's MCP client owns the call, the schema and the result.
6. For `status`, the handler asks the call for the agents that no longer hold the generated rules and the provider for
   each alias's signal, then the contract's `statusAnswer` assembles the answer. For `probe`, the handler reads
   `ctx.mcp.list()`, finds the alias's server entry, and answers OpenCode's own connection identity for it.
7. After `register`, `setup` reads the skills with `readSkills()` and registers them with
   `registerSkills(context, skills)`; the cleanup disposes that registration first, then `register`'s. The contract's
   `register` does not touch skills.

## Skills

OpenCode does not load a plugin package's skills by itself. `src/skills.ts` parses every `skills/<name>/SKILL.md`
front matter as YAML, so a `>`/`|` block scalar and its chomping variants register the text the author wrote. The name
must equal the directory, the description must be non-empty and not only a block marker, and the body is the content.
`setup` calls `registerSkills(context, skills)`; invalid YAML, a missing field or a marker-only description refuses with
the contract's `SCHEMA_VIOLATION`. The skill registration is disposed before the `register` registration.

## The provider

`src/provider/mcp.ts` is the only file that names the vendor URL. It holds:

- `MCP_URL`, the one endpoint, used by `src/accounts.ts` and nowhere else;
- `serverName` / `serverLabel` / `serverConfig`, the contract's one naming rule, the label `probe` answers and the
  per-alias server config;
- `signalOf`, the one mapping from OpenCode's MCP status to a contract signal, and `createMcpProvider`, the live read
  over `ctx.mcp.list()`.

- `src/provider/answer.ts`, which reads a tool result's JSON from its structured output or its text parts, and
  `src/provider/tools.ts`, which runs OpenRouter's tools through OpenCode's own executor for an alias's server. A
  commit runs its paid tool under a fresh inner call id, so no second prompt is forced; under `ask-changes` the commit
  itself asks once. No permission, grant or key is synthesized.

There is no network client. The plugin never talks to OpenRouter: the vendor's MCP server owns every call, and the
plugin only runs the host's own executors and reads OpenCode's local server lists. No pricing or
key-limit read precedes a paid call, and no local host USD ceiling is configured.

## Contract-backed decisions

- OpenRouter's 31 reviewed tools stay pass-through `mcp:` methods: the vendor owns them, and each keeps its reviewed
  class with no stale `effect: "ask"`. Under `options.access: "all"` non-denied methods are allowed by default;
  `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest `effect: "deny"` and
  explicit user OpenCode rules always apply. No
  `mcp:*` wildcard row is declared; each concrete row carries its own class.
- A pass-through `mcp:` method has no handler (the contract's `register` refuses one) and takes no `account` input, so it
  cannot itself be a `sources` read or an `actions` preview/commit. The plugin's own methods are the exception: the seven
  bounded spend pairs `plan_<kind>` and `commit_<kind>` are handlers the plugin owns, including `plan_decision` /
  `commit_decision` with an input-character bound. Each preview puts the exact request, target, private payload fields,
  routing, hard measurable request bound and unresolved price status in public output; each commit re-checks those
  fields and runs the vendor's tool once, asking freshly under `ask-changes` and denying under `read-only`. Batch bodies
  refuse `model`, `models`, `provider` and `max_completion_tokens` and pass other fields through. Commit answers carry a
  structured usage mark only for exact provider-reported `total_cost`; without it, the answer and its ids are still
  returned.
- The six snapshot sources are free reads over declared MCP tools, each with no supported filters or params:
  `openrouter.credits` is a private `metric` over `get-credits`; `openrouter.models` and `openrouter.providers` are
  public `table` snapshots over `list-models` and `list-providers`; `openrouter.keys` is a private one-row `table` over
  `get-current-key` that never includes a key secret or hash; `openrouter.presets` is a private `list` over `list-presets`
  capped at 50 items; and `openrouter.batches` is a private `table` over `list-batches`. Every table is bounded to 64 KB
  and reports `truncated`, `rowCount` and a `notice` when cut. `capabilities.events` is `{ changed: {} }`, and a wrapped
  commit emits it for `openrouter.credits`; a direct pass-through call does not emit it. `generations` has no list MCP
  tool, because `get-generation` requires one id, so no enumerable generations snapshot is declared.
- `send-feedback` is not an action: it is neither paid nor a change to the person's own account, so it stays a
  pass-through `send` and follows the access table. No key or preset management MCP tool exists, so no new action wraps
  account administration.

## OpenCode APIs

| API | Who calls it |
|---|---|
| `Plugin.define` | `src/index.ts` |
| `ctx.app.version` | `assertHost`, for the host gate, and `setup`, for `status` |
| `ctx.mcp.transform` | the contract's `accounts` module, called by `src/accounts.ts` with OAuth or host-configured static API-key server config |
| `ctx.integration.connection.active` | `src/accounts.ts`, for non-secret `accounts_list` id and label only |
| `ctx.mcp.list` | `src/provider/mcp.ts`, for `probe` and `status` |
| `ctx.agent.transform` and `ctx.agent.list` | `register` only, for the access rules and the unguarded agents `status` reads from the call |
| `ctx.tool.list` | `src/provider/tools.ts`, which runs OpenRouter's tools through the alias's own executor; paid typed commits run once under a fresh inner call id after confirmation |
| `ctx.tool.transform`, `ctx.rpc.register`, `ctx.permission.assert` | `register` only |

## State and caching

The plugin keeps no content cache, no credential store and no cursor. `probe` and `status` read OpenCode's server list
when they are called, so a sign-in or a failure shows up without a reload. The vendor's MCP server keeps the tools and
the OAuth; OpenCode keeps the session and credential, and for a headless deployment receives a static API key only in
its remote MCP server config. `register` keeps each preview and its result in a local file,
`opencode/plugin-data/openrouter/execution.sqlite` under `$XDG_DATA_HOME` (or `~/.local/share`), readable only by that
person's account; it holds the whole preview, with message text and names and whatever the question shortens, and no
sign-in token or key. A plan can be committed for 15 minutes, including after a restart, and the commit follows the access rules and explicit user rules.
A preview's content is deleted when its commit ends, or at the next preview or start after its 15 minutes if nobody
commits it; its ids and times and the answer of a successful commit stay for at least seven days, and a commit with an
unknown outcome stays on record without the content, so nothing is sent twice. Provider failures carry a dispatch state:
proven non-dispatch says nothing ran and no charge occurred, while post-dispatch uncertainty says the call may have
completed and is never retried automatically. When `total_cost` is absent or unconvertible, the answer and its ids,
links and parts are still returned without `usage` (never zero).

## Bundle

`scripts/build.mjs` bundles `src/index.ts` into `dist/index.js` with esbuild, run as `npm run bundle`. `@opencode/*`
stays external, because OpenCode provides it; the contract modules are bundled. `dist/index.js` is committed, because a
git dependency with a build or prepare script cannot be prepared inside OpenCode 2.6.7. CI rebuilds it and fails when the
committed file is stale (`npm run bundle && git diff --exit-code dist/`). Never edit it by hand.
