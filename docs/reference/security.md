# Security

## What leaves the machine

The plugin itself sends nothing to OpenRouter. Every tool call is OpenCode's MCP client talking to the server it signed
in to, `https://mcp.openrouter.ai/mcp`; the arguments a person or an agent passes are what leaves the machine. Catalogue
reads send only their filters. A spending tool sends its prompt or media input, and the input is exactly what the user
authorised for that call.

## Credentials

OpenRouter's hosted MCP server holds the credentials. OpenCode adds one MCP server per alias and keys OAuth per server,
so two aliases are two independent sign-ins. The plugin never sees a token, a refresh token, an `Authorization` header or a
password, stores none, prints none, and has no refresh flow of its own. `probe` answers only the server name, the label
and `verified: false`; it is OpenCode's connection identity, not a provider identity.

## Scopes

The plugin requests no OpenCode scope of its own. OpenRouter's MCP OAuth scopes are the provider's; the plugin does not
widen them. A tool the person's sign-in cannot use fails in the server and is reported at the call; a rejected or expired
sign-in appears in `status` as `needs_sign_in`, and a connection failure as `error` with a redacted reason.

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
`openrouter.transcription`, `openrouter.message`, `openrouter.batch` and `openrouter.decision`. A `plan_<kind>` preview
calls neither OpenRouter nor its MCP server, writes nothing, and answers the model and every input it would send, the
changes, the cost and a `planId`. A `commit_<kind>` takes only `{ planId }`, resolves its account from the plan the
register kept, re-checks the plan's own values with the same checks the preview ran, runs the vendor's one tool once,
and answers what it reports. A plan another action answered, a plan made for another alias, or a plan whose values no
longer pass the vendor's schema is `PLAN_INVALID` rather than a call nobody confirmed.

Every commit answer carries `trust: "untrusted"` twice: once as the envelope's own mark, and once inside `output` beside
the account and model, so the contract's answer check and an app that reads only `output` both see it. A commit is the
one door that reaches the vendor, and it reaches it for the account the plan named, with the exact input the person saw.

## No tool-executor wrapper

The plugin installs no hook around a tool call. OpenCode's permission rules, generated from the manifest's classes by the
contract's `access` module, are the only gate:

| Level | Reads | Writes and sends |
|---|---|---|
| `all` | run | ask first |
| `ask-changes` | run | ask first |
| `read-only` | run | off |

Every reviewed write or send asks before it runs at `all` and `ask-changes`, and is off under `read-only`. The two recipe
reads ask at every level. A tool OpenRouter adds later is class `write` with `effect: "ask"`, so it asks too and is off
only under `read-only`; it never runs unasked at `all`.

## Spending

Seven tools bill the account: `send-message`, `send-batch`, `send-decision`, `transcribe-audio`, `generate-image`,
`generate-speech` and `generate-video`. `send-feedback` does not bill. The plugin sets no spending cap of its own and
never represents a local estimate as a hard limit; the OpenRouter key's own cap is the provider-side control. Even under
the default `access: "all"`, a spending or sending call asks before it runs; `read-only` turns it off.

Each billed tool also has a typed action. The `openrouter.credits` source is a free `metric` snapshot of the credit
remaining, so a dashboard reads the balance before and after a spend. A commit emits `changed` for that source once the
vendor has answered, and the nudge carries no content: a refused nudge is not a failed spend, because the call already
happened and the next read is the truth.

## Reporting

Report a vulnerability through GitHub's private vulnerability reporting on this repository. Do not open a public issue
with a credential, a token or a person's data in it.
