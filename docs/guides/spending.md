# Spending

The plugin has no budget option and sets no spending cap. Seven MCP tools bill the account's OpenRouter credit:

- `send-message`, `send-batch` and `send-decision` run inference on the account's credit.
- `generate-image`, `generate-speech` and `generate-video` create media and bill the account.
- `transcribe-audio` creates text from audio and bills the account.

`send-feedback` sends feedback about a generation to OpenRouter's team and spends nothing. It still reaches another
party, so it asks like the billing tools.

## The seven spend actions

Each paid tool also has a typed preview-then-commit action with `effect: "spend"`. The `plan_*` method runs a free
preview that calls nothing: it checks your own input, then answers the model, every input it would send, the changes, the
cost and the `planId`. The `commit_*` method takes only that `planId`, runs the vendor's one tool once for the account the
plan was made for, and answers what it reports.

| Action | Preview | Commit | Vendor tool |
|---|---|---|---|
| `openrouter.image` | `plan_image` | `commit_image` | `generate-image` |
| `openrouter.speech` | `plan_speech` | `commit_speech` | `generate-speech` |
| `openrouter.video` | `plan_video` | `commit_video` | `generate-video` |
| `openrouter.transcription` | `plan_transcription` | `commit_transcription` | `transcribe-audio` |
| `openrouter.message` | `plan_message` | `commit_message` | `send-message` |
| `openrouter.batch` | `plan_batch` | `commit_batch` | `send-batch` |
| `openrouter.decision` | `plan_decision` | `commit_decision` | `send-decision` |

A commit refuses a plan another action answered, a plan made for another alias, or a plan whose values no longer pass the
vendor's schema, so the call a person confirmed is the call that runs. A video job can take minutes: call `commit_video`
once, then poll `get-video` with the returned job id, and never start a second job to check the first.

## Access levels

`access` is the ceiling for every alias:

| Level | Reads, previews and credits | Billed tools and spend commits |
|---|---|---|
| `all` | run | ask first |
| `ask-changes` | run | ask first |
| `read-only` | run | off |

Every reviewed write or send asks before it runs at `all` and `ask-changes`, and is off under `read-only`. Every
`commit_*` carries `effect: "ask"`, so a spend asks even at `all`, and the billed MCP rows ask the same way so a direct
call is fenced too. The previews run at every level, so a person can always see the cost before deciding. The two recipe
reads, `install-ori-harness` and `spawn-ori-eval`, also ask at every level because their names say install and spawn.

A tool OpenRouter adds later is class `write` with `effect: "ask"`, so it asks too and is off only under `read-only`.
It never runs unasked at `all`.

## Watching the balance

`openrouter.credits` is a free `metric` snapshot: the credit remaining in US dollars, and the purchased and used totals
behind it. Its read is `credits`, so a dashboard or an agent reads the balance the same way, and every commit emits
`changed` for it, so a dashboard refreshes after a spend.

## The provider-side control

The OpenRouter key's own cap is the limit OpenRouter enforces. The plugin never represents a local estimate as a hard
limit. The cost a preview answers says that the amount depends on the model and the output and that the plugin sets no
cap; it never promises a dollar figure it cannot enforce. For an automation that must not spend, use `read-only` and
leave the paid tools out of the schedule.

See [capabilities](../capabilities.md) for each tool's class and [security](../reference/security.md) for what leaves
the machine.
