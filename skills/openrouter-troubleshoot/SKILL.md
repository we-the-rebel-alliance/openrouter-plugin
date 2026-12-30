---
name: openrouter-troubleshoot
description: Diagnose OpenRouter MCP connection, sign-in, credit, generation, routing or tool failures with safe local checks; use only for OpenRouter plugin or MCP failures, not generic inference or gateway administration. Send feedback only when the user explicitly asks.
---

# OpenRouter troubleshooting

Find the narrowest verified explanation and give one concrete next step. Diagnostics use reads; never turn them into a
spending test or account administration.

## Look

1. Identify the failing operation, when it failed, what it answered, and whether a generation id exists. Do not ask for an
   API key in chat.
2. Read `tools.openrouter.status` for the plugin's version, host and every alias's state, and `tools.openrouter.probe` to
   see which OpenCode MCP server an alias signs in to. Confirm the expected alias and that the server is the vendor's.
   A missing or wrong alias is `ACCOUNT_REQUIRED` or `ACCOUNT_UNKNOWN`; pass an alias `status` lists rather than trying a
   different account.
3. If the server is connected, `ping` checks reachability. A successful ping does not prove that every tool or model is
   authorised.
4. For a sign-in failure, distinguish missing from expired or revoked access when OpenCode reports it, then guide the
   person through OpenCode's own MCP sign-in. Let OpenCode collect and hold the credential: do not copy it, store it,
   ask for a pasted key or build a refresh flow. A headless deployment may configure a static key through the host's
   remote MCP config (`accounts.<alias>.credential` or `apiKeyEnv`), never through tool input. After sign-in, read `status` again to confirm
   recovery; a failed alias does not change the others.
5. After an out-of-credit or key-limit error, use `get-current-key` first for the key's limit, remaining limit, reset and
   usage, then `get-credits` for the account balance. Keep account credit, a key cap and a workspace budget apart. Never
   repeat a key's label if it looks like a key. `tools.openrouter.credits` is the private balance of the selected alias;
   never read another alias to explain it.
6. For a known generation, `get-generation` shows the cost, tokens, provider, model and timing it actually returns. Do not
   invent fields it omits or present a timeout as proof that nothing ran. For a batch or video job, read `get-batch`,
   `list-batches` or `get-video`.
7. For model or routing failures, validate the id with `get-model` or `list-models`, then read `list-model-endpoints`,
   `list-providers` and `get-endpoint-uptime-history` for the failure window. Use `search-docs` for current error,
   authentication, routing and request-format guidance.

## Retry rules

Retry a read only when the failure looks temporary, with a bounded wait. Stop on an authorisation or budget failure.
Paid direct MCP tools follow the access table: allow-by-default under `all`, ask under `ask-changes`, denied under
`read-only`; paid work is declared only through typed `plan_*` and `commit_*` actions, with a hard request bound and the
contract's unknown-price `cost` shape. Under `ask-changes` each commit asks freshly with required metadata and no saved
answer; under `all` it is allowed by default and under `read-only` denied. A commit runs OpenRouter's tool once through
its fresh inner call id; there is no local host USD ceiling. Never repeat a spending or feedback call
after an unclear outcome: read `get-generation`, `get-batch` or `get-video` to see what actually ran, then
reconcile with `get-current-key` or `get-credits`. A paid refusal proven before dispatch says nothing was dispatched and no
charge occurred; an ambiguous paid outage says the outcome is uncertain and may
have completed, and the plugin does not dispatch a duplicate.
A commit answer carries a `usage` mark only when the provider reports exact cost convertible to whole microdollars;
when the cost is absent or unconvertible, the answer and its ids are still returned without `usage`, which never means
zero: look the charge up with `get-generation`, `get-batch` or `get-video`. A declined or blocked ask is final: report it and do not retry through another alias, tool or session.
Diagnostics never call `send-message`, `send-decision`, `send-batch`, `transcribe-audio`, `generate-image`,
`generate-speech` or `generate-video`.

A tool OpenRouter adds later matches no declared row: under `options.access: "all"` it is allowed by default,
`ask-changes` prompts for it, `read-only` denies it, and manifest `effect: "deny"` and explicit user OpenCode rules
always apply. Do not use an unknown or unlisted tool as a workaround.

## Feedback only on request

Use `send-feedback` only when the user explicitly asks to submit feedback about a generation. Diagnosing or summarising a
failure is not permission to send it. If the user only wants a draft, return the draft and send nothing. Report success
only when the tool confirms submission; on an unclear failure, say the outcome is unknown and do not resubmit.

## Report

State what you observed, the most likely explanation with its uncertainty, the evidence, one next step the person can take
now, and what was not checked. Keep observation and inference apart. Quote only safe ids, codes and retry times; never a
token, a header or a prompt body. Offer feedback only as a separate option, and only for a generation. If `status` reports
an untested host (`HOST_UNTESTED` in older hosts), the supported beta host is 2.6.7; only a missing host function refuses.
