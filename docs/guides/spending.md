# Spending

The plugin has no budget option and sets no spending cap. Seven tools bill the account's OpenRouter credit:

- `send-message`, `send-batch` and `send-decision` run inference on the account's credit.
- `generate-image`, `generate-speech` and `generate-video` create media and bill the account.
- `transcribe-audio` creates text from audio and bills the account.

`send-feedback` sends feedback about a generation to OpenRouter's team and spends nothing. It still reaches another
party, so it asks like the billing tools.

## Access levels

`access` is the ceiling for every alias:

| Level | Reads | Writes and sends |
|---|---|---|
| `all` | run | ask first |
| `ask-changes` | run | ask first |
| `read-only` | run | off |

Every reviewed write or send asks before it runs at `all` and `ask-changes`, and is off under `read-only`. The two
recipe reads, `install-ori-harness` and `spawn-ori-eval`, also ask at every level because their names say install and
spawn.

A tool OpenRouter adds later is class `write` with `effect: "ask"`, so it asks too and is off only under `read-only`.
It never runs unasked at `all`.

## The provider-side control

The OpenRouter key's own cap is the limit OpenRouter enforces. The plugin never represents a local estimate as a hard
limit. For an automation that must not spend, use `read-only` and leave the paid tools out of the schedule.

See [capabilities](../capabilities.md) for each tool's class and [security](../reference/security.md) for what leaves
the machine.
