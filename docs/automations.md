# Automations

The plugin declares six sources, each a free snapshot: `openrouter.credits` (a private `metric` of the selected alias's
remaining credit), `openrouter.models` and `openrouter.providers` (public `table` snapshots of the catalogue and provider
directory), `openrouter.keys` (a private one-row `table` of current-key metadata that never includes a key secret or
hash), `openrouter.presets` (a private `list` of up to 50 saved presets) and `openrouter.batches` (a private `table` of
batches). None has supported filters or params. They are snapshots, not an events feed, so they carry no cursor and
nothing arrives on a timer. An automation may read them on a schedule, and each read is free; a wrapped commit emits
`changed` for `openrouter.credits`. A tool OpenRouter adds later matches no declared row: under `options.access: "all"`
it is allowed by default, `ask-changes` prompts for it, `read-only` denies it, and manifest `effect: "deny"` and explicit
user OpenCode rules always apply, so an automation cannot rely on an unreviewed vendor tool without considering the access
level.

The seven bounded spend actions are the one place an automation could spend: `plan_*` always runs, because it writes
nothing, and a `commit_*` enforces the preview's same request, target and bound and runs once on stock OpenCode 2.6.7
under its plan binding with no pricing or key-limit pre-read. Under `options.access: "all"` non-denied methods are
allowed by default; `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest
`effect: "deny"` and explicit user OpenCode rules always apply. Never put a spend commit on a schedule without the person's
explicit agreement, and use `read-only` when an automation must not spend.

OpenRouter's seven action-backed raw paid MCP tools follow the same access table: allow-by-default under `all`, ask
under `ask-changes`, denied under `read-only`. `send-feedback` is class `send` and follows the same table. The plugin
sets no spending cap of its own and has no local host USD ceiling; a preview states its request bound (or length unknown
for `audio_url` transcription and unbounded batches) and an unresolved price status.
