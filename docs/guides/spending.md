# Spending

Seven vendor tools bill the account's OpenRouter credit: `send-message`, `send-batch`, `send-decision`,
`transcribe-audio`, `generate-image`, `generate-speech` and `generate-video`. Their direct MCP rows follow the access
table: allow-by-default under `all`, ask under `ask-changes`, denied under `read-only`. Paid work is declared through the
typed preview-then-commit actions.

On stock OpenCode 2.6.7, every paid commit runs once under its plan binding (once in total per commit) with no pricing or
key-limit pre-read and no local host USD ceiling; a host-signed grant path stays strictly USD-bounded.

`send-feedback` sends feedback about a generation to OpenRouter's team and spends nothing. It still reaches another
party, so it stays class `send`: allowed by default under `all`, asked under `ask-changes`, denied under `read-only`. The
two recipe reads `install-ori-harness` and `spawn-ori-eval` return instructions and run nothing; both are plain reads.

## The seven bounded spend actions

Each supported paid tool has a typed preview-then-commit action with `effects: ["spend"]` and `reversible: false`,
because there is no undo action. The `plan_*` method runs a free preview that calls nothing: it checks your own input,
then answers the exact vendor request, the target (account, MCP server, endpoint, tool, model and routing), the private
payload fields that leave the machine, the routing, the changes, the cost statement, the structured unresolved price
status and a hard, measurable request bound (or length unknown for `audio_url` transcription and unbounded batches).
The commit takes only that `planId`, resolves its account from the plan, re-checks the same request, target, bound and
routing, and runs the confirmed vendor tool once on stock OpenCode 2.6.7 (no pricing or key-limit pre-read). Under
`ask-changes` it asks freshly with `metadata: { required: true, input }` and no saved answer; under `all` it is allowed by
default under the plan binding; under `read-only` it is denied. A plan whose request, target or bound changed is refused
before dispatch.

| Action | Preview | Commit | Vendor tool | Hard request bound |
|---|---|---|---|---|
| `openrouter.image` | `plan_image` | `commit_image` | `generate-image` | one call, one image |
| `openrouter.speech` | `plan_speech` | `commit_speech` | `generate-speech` | one call, at most the input text's character count |
| `openrouter.video` | `plan_video` | `commit_video` | `generate-video` | one job, at most the required `duration` seconds |
| `openrouter.transcription` | `plan_transcription` | `commit_transcription` | `transcribe-audio` | one call, at most the decoded bytes of `audio_base64`; length unknown for `audio_url` |
| `openrouter.message` | `plan_message` | `commit_message` | `send-message` | one call, at most the required `max_tokens` output tokens |
| `openrouter.batch` | `plan_batch` | `commit_batch` | `send-batch` | one submission, total at most the sum of the bodies' token caps; length unknown when one has none |
| `openrouter.decision` | `plan_decision` | `commit_decision` | `send-decision` | one call, at most the input state and question characters; no output-token field exists |

## Preview and price status

A preview makes no provider call and resolves no USD price. Its structured `price` field has `status: "unresolved"` and
`currency: "USD"`, and states no USD price or zero placeholder. The request bound is in images, characters, tokens,
seconds, bytes or requests, or says that the length is unknown. It is not a dollar estimate, and no rate is hardcoded,
guessed or invented. The commit reads no price and no key limit first; read `list-model-endpoints` and
`get-current-key`, both free, or the `openrouter.models` and `openrouter.keys` snapshots, to compare prices or check the
key's limit before you approve.

## Refused or unsupported spend

- A message without `max_tokens` is refused: it has no hard output-token bound.
- A video without `duration` is refused: it has no hard video-second bound.
- A transcription accepts either `audio_url` (with length unknown in the preview) or `audio_base64` with `format`, up to
  44,000 base64 characters.
- A batch accepts `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1/embeddings` and `/v1/audio/speech`.
  Extra body fields such as `temperature` are passed through; `model`, `models`, `provider` and `max_completion_tokens`
  are refused. When no output-token bound is present (or for embeddings and speech), the preview states length unknown.
- OpenRouter's decision request (`send-decision`) exposes no output-token field. Its typed action discloses an
  input-character bound; its direct MCP tool follows the access table.
- Every raw paid MCP tool follows the access table: allow-by-default under `all`, ask under `ask-changes`, denied under
  `read-only`. On stock OpenCode 2.6.7, a typed commit runs once under its plan binding.

A commit refuses a plan another action answered, a plan made for another alias, or a plan whose request, target,
payload, routing or bound no longer matches. A declined ask is final: tell the person it was not done and do not try
another alias, action or tool. If a paid call fails before dispatch, the error says nothing was dispatched and no charge
occurred. If it fails after dispatch may have started, the plugin reports an uncertain outcome and points to
`get-generation`, `get-batch` or `get-video`; it never retries automatically, and replaying that `planId` answers
`PLAN_USED` without dispatching another call. A video job can take minutes: call `commit_video` once, then poll
`get-video` with the returned job id, and never start a second job to check the first.

## Measured usage and uncertainty

A commit answer includes a structured `usage` field when the provider answer reports a valid exact `total_cost`;
the field has `status: "measured"`, `currency: "USD"`, exact `usd_micros` and its provider source. When `total_cost` is
absent, `null`, unreadable, negative, overflowing or cannot convert exactly to whole microdollars, the answer is still
returned without `usage` (never as zero), together with every id (`id`, `generation_id`, `job_id`, `batch_id`), link
and file/image part so the caller can reconcile with `get-generation`, `get-batch` or `get-video` and then
`get-current-key` or `get-credits`. A measured mark is provider-reported cost, not proof of the final account bill.

## Access levels

`access` is the ceiling for every alias:

| Level | Reads, previews and snapshot sources | Mutating methods and pass-through tools | Spend commits |
|---|---|---|---|
| `all` | run | run | run |
| `ask-changes` | run | ask first | ask first |
| `read-only` | run | denied | denied |

Under `options.access: "all"` non-denied methods are allowed by default; `ask-changes` prompts for mutating and
undeclared calls, `read-only` denies them, and manifest `effect: "deny"` and explicit user OpenCode rules always apply.
The previews and six free snapshot sources run at every level, so a person can always see the exact request, bound and
unresolved price status before deciding. `send-feedback` is class `send` and follows the same table; the two recipe reads
`install-ori-harness` and `spawn-ori-eval` are plain reads.

A tool OpenRouter adds later matches no declared row: under `options.access: "all"` it is allowed by default,
`ask-changes` prompts for it, `read-only` denies it, and manifest `effect: "deny"` and explicit user OpenCode rules always
apply until it is reviewed and added to the concrete expansion.

## Watching the balance

`openrouter.credits` is a free, private `metric` snapshot: the selected alias's credit remaining in US dollars, and the
purchased and used totals behind it. It has no supported filters or params, so a read is whole-source consent for that
alias. Its read is `credits`, so a dashboard or an agent reads the balance the same way, and every plugin commit emits
`changed` for it, so a dashboard refreshes after a wrapped spend. A direct call to a paid MCP tool emits
no `changed`, so read the balance again after one. The source declares `cost: { class: "free" }` with no price units.

The other free snapshots are `openrouter.models` and `openrouter.providers` (public 64 KB tables, never private),
`openrouter.keys` (a private one-row table of current-key metadata that never includes a key secret or hash),
`openrouter.presets` (a private list of up to 50 saved presets) and `openrouter.batches` (a private table). Each reads
one free declared MCP tool and has no supported filters or params.

## The provider-side control

The OpenRouter key's own finite spend limit is the provider-side USD control. OpenRouter
enforces it; the plugin does not read it before a commit. The plugin enforces the declared request bound and never
represents a local estimate or a static price as a hard dollar limit. For an automation that must not spend, use `read-only` and leave
every spend commit out of the schedule.

See [capabilities](../capabilities.md) for each tool's class and [security](../reference/security.md) for what leaves
the machine.
