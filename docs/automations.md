# Automations

The plugin declares one source, `openrouter.credits`: a private `metric` snapshot of the selected alias's remaining
credit with no supported filters or params. It is a snapshot, not an events feed, so it carries no cursor and nothing
arrives on a timer. An automation may read it on a schedule to watch a balance, and each read is free; a wrapped commit
emits `changed`. A tool OpenRouter adds later matches no declared row and asks by default, so an automation cannot
rely on an unreviewed vendor tool.

The seven bounded spend actions are the one place an automation could spend: `plan_*` always runs, because it writes
nothing, and a `commit_*` asks even at `access: "all"`, enforces the preview's same request, target and bound, runs once
on stock OpenCode 2.6.7 after confirmation with no pricing or key-limit pre-read, and is off under `read-only`. Never
put a spend commit on a schedule without the person's explicit agreement, and use `read-only` when an automation must
not spend.

OpenRouter's seven action-backed raw paid MCP tools ask every time through the shared MCP guard (the typed actions show
more before the person decides), and `read-only` turns them off. `send-feedback` still asks before it runs even at
`access: "all"`. The plugin sets no spending cap of its own and has no local host USD ceiling; a preview states its
request bound (or length unknown for `audio_url` transcription and unbounded batches) and an unresolved price status.
