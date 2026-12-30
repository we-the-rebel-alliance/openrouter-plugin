# Capabilities

Every method, source, action and bus event the manifest declares.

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

## Notes

- **31 pass-through tools.** Each `mcp:<tool>` row is one tool OpenRouter's hosted server owns. The plugin registers no
  handler for them and never proxies a call: OpenCode talks to the server it signed in to, and the plugin only declares
  each tool's class and access rule. The tools take no `account`: the alias is the server, so `work` is
  `tools["openrouter-work"]["<tool>"]`. The MCP tool's own permission is `<server>_<tool>`, so a rule for `openrouter-work`
  never reaches `openrouter-personal`.
- **Reads.** Twenty-one tools read public catalogue data, the account's own batches, credits, key metadata, generations,
  presets and video jobs, or the docs. `get-session-cost` reports published per-session costs in coding harnesses, not
  the account's spend.
- **Recipes are plain reads.** `install-ori-harness` and `spawn-ori-eval` return instructions and run nothing; their
  reviewed class is `read` with no stale `effect: "ask"`.
- **Paid direct MCP tools follow the access table.** `generate-image`, `generate-speech`, `generate-video`,
  `transcribe-audio`, `send-message`, `send-batch` and `send-decision` keep their truthful classes without stale
  `effect: "ask"`: allow-by-default under `all`, ask under `ask-changes`, denied under `read-only`. A direct call has no
  preview, stated bound or protection against repeating it, so prefer the typed actions.
- **Sends follow the access table.** `send-feedback` sends feedback about a generation to OpenRouter's team and spends
  nothing; it stays class `send`, so `ask-changes` asks first, `read-only` denies it and `all` allows it by default.
- **No `mcp:*` wildcard row is declared.** The specific reviewed rows above carry their own classes, so a known read
  keeps running at `read-only`; a tool OpenRouter adds later matches no declared rule: under `options.access: "all"` it is
  allowed by default, `ask-changes` prompts for it, `read-only` denies it, and manifest `effect: "deny"` and explicit user
  OpenCode rules always apply.
- **Six free snapshot sources.** `openrouter.credits` is a private `work` `metric` snapshot of the selected alias's
  credit remaining in US dollars, and the purchased and used totals behind it; it reads `get-credits`, has no supported
  filters or params, and its `bus` signal emits `changed` after each wrapped commit. `openrouter.models` and
  `openrouter.providers` are public `code` `table` snapshots over `list-models` and `list-providers`;
  `openrouter.keys` is a private `work` one-row `table` over `get-current-key` that never includes a key secret or hash;
  `openrouter.presets` is a private `work` `list` over `list-presets` capped at 50 items; and `openrouter.batches` is a
  private `work` `table` over `list-batches`. Every source declares `cost: { class: "free" }` with no price units,
  `maxBytes: 65536`, its one declared operation and no supported filters or params. Every table reports `truncated`,
  `rowCount` and a `notice` when its bound cuts rows, and each probe answers the alias's own MCP server identity with its
  source name. No enumerable generations source is declared because `get-generation` requires one id and the server has
  no list tool; no key or preset management MCP tool exists, so no new action wraps account administration.
- **Seven bounded spend actions.** `openrouter.image`, `openrouter.speech`, `openrouter.video`, `openrouter.transcription`,
  `openrouter.message`, `openrouter.batch` and `openrouter.decision` are typed preview-then-commit actions with
  `effects: ["spend"]` and `reversible: false`, because there is no undo action. Each `plan_*` method is a read: it
  writes nothing, calls neither OpenRouter nor its MCP server, and answers the exact request, target, private payload
  fields, routing, changes, cost and a hard, measurable request bound in its public output, plus the `planId`. Each
  `commit_*` method takes only `{ planId }`: it resolves its account from the plan the register kept, re-checks the same
  request, target, payload, routing and bound, and runs OpenRouter's tool once on stock OpenCode 2.6.7 under its plan
  binding (no pricing or key-limit pre-read and no local host USD ceiling). Under `ask-changes` it asks freshly first;
  under `all` it is allowed by default and `read-only` denies it. A preview states an unresolved price
  status (`{ kind: "unknown", unit: "calls", limit: 1, note }`); a host-signed grant path stays strictly USD-bounded. A
  plan another action answered, a plan made for another alias, or a plan whose request, target or bound changed is
  refused instead of run. A commit answer carries a structured `usage` mark when the
  provider reports exact `total_cost` convertible to whole microdollars; when `total_cost` is absent or unconvertible, the
  answer is still returned without `usage` (never as zero), with every returned id, link and file/image part.
- **Request bounds and overrides.** A message requires `max_tokens` and a video requires `duration`. A transcription
  accepts `audio_url` (with length unknown in the preview) or bounded `audio_base64` with `format`. A batch accepts
  `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1/embeddings` and `/v1/audio/speech`, passes through extra
  body fields such as `temperature`, states length unknown when no token bound is present, and refuses `model`, `models`,
  `provider` and `max_completion_tokens`. The decision action has an input-character bound; its direct MCP tool follows
  the same access table.
- **Permissions follow the access level.** Under `options.access: "all"` non-denied methods are allowed by
  default; `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest `effect: "deny"`
  and explicit user OpenCode rules always apply. No method carries a stale `effect: "ask"`. The previews and six free snapshots run at every level, so a person
  can always see the exact request, stated bound and unresolved price status before deciding. Under `ask-changes` paid
  direct MCP tools and commits ask through the shared MCP guard, while a commit's fresh inner call id runs without a
  second question. Credentials stay host-owned: OAuth through
  OpenCode's MCP sign-in, or a headless API key configured by `accounts.<alias>.credential` / `apiKeyEnv` in the host's
  remote MCP config with `oauth: false`; no tool input accepts a key and no answer reports one.
- **The vendor's own names.** Every action input keeps the vendor's parameter names and types: `aspect_ratio`,
  `resolution`, `reference_image_urls`, `first_frame_image_url`, `last_frame_image_url`, `response_format`, `audio_base64`,
  `timestamps` and `diarize` for media; `message`, `system`, `provider`, `reasoning_effort`, `max_tokens` and `timeout_ms`
  for a message; `endpoint`, `model`, canonical `requests` bodies and `provider_only` for a batch; `state`, `questions`
  and `provider` for a decision. A value outside a tool's schema is refused before a plan exists.
- **`send-feedback` is not an action.** It reports feedback about a generation to OpenRouter's team, and it is neither
  paid nor a change to the person's own account, so it stays a pass-through `send` that follows the access table. Nothing
  wraps it in a preview and a commit.
- **One bus event.** A commit emits `changed` for `openrouter.credits`, the source every spend action declares it
  applies to, so a dashboard reading the balance refreshes. The nudge carries no content, and it is best effort: the
  vendor call has already happened, so a refused nudge is not a failed spend.
- **`status` and `probe`.** `status` takes no account and reports the version, host and every alias. The contract
  `status` shape is closed and has no `access` field: the access level is the `access` option and the generated
  permission rules, and a missing rule shows as `unguardedAgents` and `nextStep`. `probe` answers OpenCode's own MCP
  server identity for one alias and one source, defaulting to `credits`; it reads no catalogue content.