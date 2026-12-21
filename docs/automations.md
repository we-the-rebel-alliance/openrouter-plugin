# Automations

The plugin declares one source, `openrouter.credits`: a `metric` snapshot of the account's remaining credit. It is a
snapshot, not an events feed, so it carries no cursor and nothing arrives on a timer. An automation may read it on a
schedule to watch a balance, and each read is free.

The seven spend actions are the one place an automation could spend: `plan_*` always runs, because it writes nothing, and
a `commit_*` asks even at `access: "all"` and is off under `read-only`. Never put a spend commit on a schedule without the
person's explicit agreement, and use `read-only` when an automation must not spend.

The MCP tools remain pass-through: a spending or sending call asks before it runs even at `access: "all"`, and the plugin
sets no spending cap. For an automation that must not spend, use `read-only` and leave every paid tool and every spend
commit out of the schedule.
