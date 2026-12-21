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
| `mcp:*` | write | optional | none |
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

### Sources

| Source | Kind | Reads or output | Method | Cost |
|---|---|---|---|---|
| `openrouter.credits` | snapshot | `metric` | `credits` | free |

### Actions

| Action | Effect | Preview | Commit |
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
- **Recipes ask.** `install-ori-harness` and `spawn-ori-eval` return instructions and run nothing, but their names say
  install and spawn, so both carry `effect: "ask"` and ask under every access level.
- **Writes bill.** `generate-image`, `generate-speech`, `generate-video` and `transcribe-audio` create new media or text
  and spend the account's credit. Each carries `effect: "ask"`, so it asks at `all` and `ask-changes` and is off under
  `read-only`.
- **Sends bill or reach someone.** `send-message`, `send-batch` and `send-decision` run inference on the account's credit;
  `send-feedback` sends feedback about a generation to OpenRouter's team and spends nothing. All four are class `send`, as
  contract §16 requires for a `send_*` name, and all four carry `effect: "ask"`: they ask at `all` and `ask-changes` and
  are off under `read-only`.
- **`mcp:*` is a write.** A tool OpenRouter adds later is unreviewed: class `write` with `effect: "ask"` makes it ask at
  `all` and `ask-changes` and stay off under `read-only`, so it never runs unasked. The specific rows above carry the
  reviewed classes and are emitted after the wildcard, so a known read keeps running at `read-only`.
- **One source, and it is free.** `openrouter.credits` is a `metric` snapshot: the credit remaining in US dollars, and
  the purchased and used totals behind it. It reads OpenRouter's `get-credits`, which spends nothing, and it declares
  `cost: { class: "free" }`. Its read is `credits`, so a dashboard or an agent reads the balance the same way, and its
  probe answers the alias's own identity.
- **Seven spend actions.** `openrouter.image`, `openrouter.speech`, `openrouter.video`, `openrouter.transcription`,
  `openrouter.message`, `openrouter.batch` and `openrouter.decision` are typed preview-then-commit actions with
  `effect: "spend"`. Each `plan_*` method is a read: it checks the person's own input, writes nothing, calls neither
  OpenRouter nor its MCP server, and answers the model and every input it would send, the changes, the cost and the
  `planId`. Each `commit_*` method takes only `{ planId }`: it resolves its account from the plan the register kept,
  re-validates the plan's own values with the same checks the preview ran, runs the vendor's one tool once, and answers
  what it reports. A plan another action answered, a plan made for another alias, or a plan whose values no longer pass
  the vendor's schema is refused instead of run.
- **Every commit asks.** Each `commit_*` row carries `effect: "ask"`, so a spend asks even at `access: "all"` and is
  off under `read-only`. The preview runs at every level, so a person can always see the cost before deciding. The
  billed MCP tools keep their own `effect: "ask"` too, so a direct call is fenced the same way as an action.
- **The vendor's own names.** Every tool input keeps the vendor's parameter names and types: `aspect_ratio`,
  `resolution`, `reference_image_urls`, `first_frame_image_url`, `last_frame_image_url`, `response_format`, `audio_url`,
  `audio_base64`, `timestamps` and `diarize` for the media tools; `message`, `system`, `provider`, `reasoning_effort`,
  `max_tokens` and `timeout_ms` for a message; `endpoint`, `model`, `requests` and `provider_only` for a batch; `state`
  and `questions` for a decision. A value outside a tool's schema is refused before a plan exists.
- **`send-feedback` is not an action.** It reports feedback about a generation to OpenRouter's team, and it is neither
  paid nor a change to the person's own account, so it stays a pass-through `send` with `effect: "ask"`. Nothing wraps
  it in a preview and a commit.
- **One bus event.** A commit emits `changed` for `openrouter.credits`, the source every spend action declares it
  applies to, so a dashboard reading the balance refreshes. The nudge carries no content, and it is best effort: the
  vendor call has already happened, so a refused nudge is not a failed spend.
- **`status` and `probe`.** `status` takes no account and reports the version, host and every alias. The contract
  `status` shape is closed and has no `access` field: the access level is the `access` option and the generated
  permission rules, and a missing rule shows as `unguardedAgents` and `nextStep`. `probe` answers OpenCode's own MCP
  server identity for one alias; it reads no catalogue content.
