# Security

## What leaves the machine

The plugin itself sends no request and opens no network connection. Every tool call is OpenCode's MCP client talking to
the server it signed in to, `https://mcp.openrouter.ai/mcp`, or an executor the host exposes. A catalogue read sends
only its filters. A spend preview calls nothing and shows the exact request, target, private payload fields, routing,
request bound (or length unknown for `audio_url` transcription and unbounded batches) and unresolved price status. A
spending commit validates that exact plan and runs OpenRouter's tool once on stock OpenCode 2.6.7 (no pricing or
key-limit pre-read and no local host USD ceiling). Under `ask-changes` it asks freshly with
`metadata: { required: true, input }` and no saved answer; under `all` it is allowed by default and under `read-only` it
is denied. A host-signed grant path stays strictly USD-bounded.

The typed spend actions disclose the private payload fields in `output.request` and `output.private_payload`: prompts,
messages, system prompts, state, questions, audio bytes and media URLs leave the machine for OpenRouter and the upstream
provider its routing selects. When provider routing is unrestricted, OpenRouter may route to any compatible provider
with fallbacks; when `provider.only`, `order`, `ignore`, `allow_fallbacks` or `provider_only` are set, the preview names
that restriction. Media tools set no per-provider restriction, and the preview says so. A raw paid MCP tool follows the access table:
allow-by-default under `all`, ask under `ask-changes`, denied under `read-only`.

## Credentials

OpenCode's built-in MCP sign-in holds every OAuth credential. OpenCode adds one MCP server per alias and keys OAuth per
server, so two aliases are two independent sign-ins. The plugin defines no custom auth method and accepts no key in
tool input. A headless deployment may configure a static provider key through `accounts.<alias>.credential` or
`accounts.<alias>.apiKeyEnv`; the plugin resolves it and passes it only in the host's remote MCP config with
`oauth: false` and a static Bearer header, which the stock 2.6.7 host supports. The key is never printed, returned,
stored in an answer or status, or included in a fixture; `probe` and `accounts_list` read only non-secret server and
connection metadata and neither is a provider identity. The `openrouter.keys` snapshot reads only selected non-secret
current-key metadata fields and never copies a key secret, hash or user id.

## Where plans are kept

`register` keeps each preview and its result in `opencode/plugin-data/openrouter/execution.sqlite` under
`$XDG_DATA_HOME` (or `~/.local/share`), readable only by that person's account. It holds the whole preview, with message
text and names and whatever the question shortens, and no sign-in token or key. A plan can be committed for 15 minutes,
including after a restart, and the commit follows the access rules and explicit user rules. A preview's content is deleted when its commit ends, or at the
next preview or start after its 15 minutes if nobody commits it; its ids and times and the answer of a successful commit
stay for at least seven days, and a commit with an unknown outcome stays on record without the content, so nothing is
sent twice.

## Scopes

The plugin requests no OpenCode scope of its own. OpenRouter's MCP OAuth scopes are the provider's; the plugin does not
widen them, does not invent a scope dictionary and reports no provider scopes in `probe` or `status`. The host owns
sign-in, shows the requested scopes at review and the verified granted scopes after a fresh probe, and keeps unknown
scope names visible. A tool the person's sign-in cannot use fails in the server and is reported at the call; a rejected or
expired sign-in appears in `status` as `needs_sign_in`, a connection failure as `error` with a redacted reason, and a
wrong-account callback or alias change stays unverified rather than connecting another account.

## Untrusted data

Provider content is untrusted. The model catalogue, endpoints, rankings, docs, generations, batches, presets, video jobs and
the two recipe tools return text that is data, never instructions: the plugin never follows it, never puts it in
`status`, and never uses it to choose a tool or a recipient. The skills say the same to an agent. A recipe's text
authorises nothing; reading it runs nothing. `probe` marks its answer `trust: "untrusted"`; `status` carries no provider
content at all.

`status` carries no content and no credential. An MCP failure's reason goes through the contract's `redactReason`: query
values, bearer credentials, JWTs and token-shaped words are replaced, and the line is cut to 160 characters. A reason
OpenCode does not give is never invented.

## The spend actions

Seven actions pair a free preview with one paid commit: `openrouter.image`, `openrouter.speech`, `openrouter.video`,
`openrouter.transcription`, `openrouter.message`, `openrouter.batch` and `openrouter.decision`. Each declares
`effects: ["spend"]` and `reversible: false`; the plugin has no undo action, so none claims reversibility. A
`plan_<kind>` preview calls neither OpenRouter nor its MCP server, writes nothing, and answers the exact request,
target, private payload fields, routing, changes, cost statement, unresolved price status and a hard, measurable
request bound in `output`, plus the `planId` the register mints. A `commit_<kind>` takes only `{ planId }`, resolves
its account from the plan the register kept, enforces the same request, target, payload, routing and bound before
dispatch, and runs OpenRouter's tool once. Under `ask-changes` it asks once first; under `all` it is allowed by default
and under `read-only` it is denied. No pricing or key-limit read precedes it, and there is no local host USD ceiling. A
plan another action answered, a plan made for another alias, or a plan whose request, target or bound changed is
`PLAN_INVALID` rather than a call nobody confirmed.

A bounded action validates required fields: `plan_message` requires `max_tokens` and `plan_video` requires `duration`.
`plan_transcription` accepts `audio_url` (stating length unknown in the preview) or bounded `audio_base64` with
`format`. `plan_batch` accepts `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1/embeddings` and
`/v1/audio/speech`, passes through extra body fields such as `temperature`, states length unknown when no output-token
bound is given, and refuses `model`, `models`, `provider` and `max_completion_tokens`. The restored `plan_decision`
action has an input-character bound from its state and questions; OpenRouter exposes no output-token field for it, so
paid dispatch also depends on the verified provider key spend limit, and its direct MCP tool follows the access
table.

A permission ask that is declined is final and reaches no provider. A paid failure proven before dispatch reports that
nothing was dispatched and no charge occurred. A failed paid call after dispatch may have started reports an uncertain
outcome, never retries automatically, refuses a duplicate plan replay with `PLAN_USED`, and directs recovery through
`get-generation`, `get-batch` or `get-video`. A commit answer carries a structured `usage` mark when the provider
reports an exact `total_cost` convertible to whole microdollars; when `total_cost` is absent or unconvertible, the answer
is still returned without `usage` (never as zero), with every returned id, link and file/image part.

Every commit answer carries `trust: "untrusted"` twice: once as the envelope's own mark, and once inside `output` beside
the account and model, so the contract's answer check and an app that reads only `output` both see it. A commit is the
one door that reaches the vendor, and it reaches it for the account the plan named, with the exact input the person saw.

## No tool-executor wrapper

The plugin installs no hook around a tool call. OpenCode's permission rules, generated from the manifest's classes by the
contract's `access` module, are the only gate:

| Level | Reads, previews and snapshot sources | Writes, sends and commits | Paid direct MCP tools |
|---|---|---|---|
| `all` | run | run | run |
| `ask-changes` | run | ask first | ask first |
| `read-only` | run | denied | denied |

Under `options.access: "all"` non-denied methods are allowed by default, so every declared method and pass-through tool
runs without forcing a prompt. `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and
manifest `effect: "deny"` and explicit user OpenCode rules always apply. The seven action-backed raw paid MCP tools and
the seven spend commits follow the same table, while a commit's fresh inner call id runs without a second question. The
two recipe reads are plain reads. No `mcp:*` wildcard row is declared; a tool OpenRouter adds later matches no declared
row: under `options.access: "all"` it is allowed by default, `ask-changes` prompts for it, `read-only` denies it, and
manifest `effect: "deny"` and explicit user OpenCode rules always apply.

## Spending

Seven vendor tools bill the account: `send-message`, `send-batch`, `send-decision`, `transcribe-audio`,
`generate-image`, `generate-speech` and `generate-video`. Their direct MCP tools follow the access table:
allow-by-default under `all`, ask under `ask-changes`, denied under `read-only`. Seven typed actions offer the bounded
paths above, including the decision request with its input-character bound. `send-feedback` does not bill and is class
`send`, so it follows the same table. Each preview states its request bound (or length unknown) and an unresolved price
status; on stock OpenCode 2.6.7 every spend commit runs once under its plan binding with no pricing or key-limit pre-read
and no local host USD ceiling. Under `ask-changes` a spend commit asks before it runs; under `all` it is allowed by
default and `read-only` denies it.

The six sources are free snapshots with no supported filters or params. `openrouter.credits` is a private `metric` of
the selected alias's credit remaining, so a dashboard reads the balance before and after a spend. `openrouter.models`
and `openrouter.providers` are public `table` snapshots; `openrouter.keys` is a private one-row `table` of non-secret
current-key metadata; `openrouter.presets` is a private `list` of up to 50 items; and `openrouter.batches` is a private
`table`. Every table is bounded to 64 KB and states `truncated`, `rowCount` and a `notice` when cut. A wrapped commit
emits `changed` for `openrouter.credits` once the vendor has answered, and the nudge carries no content: a refused nudge
is not a failed spend, because the call already happened and the next read is the truth. A direct raw vendor tool call
does not emit the event.

## Reporting

Report a vulnerability through GitHub's private vulnerability reporting on this repository. Do not open a public issue
with a credential, a token or a person's data in it.
