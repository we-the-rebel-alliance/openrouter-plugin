# OpenRouter plugin

OpenRouter's hosted MCP tools for an OpenCode agent. A person signs in to one or more OpenRouter accounts through
OpenCode's MCP OAuth, and their agent reads models, prices, credit and generations and sends bounded messages, media and
feedback. The plugin adds named accounts, the permission rules, `status`, `accounts_list`, `probe`, six free snapshot
sources (`credits`, `models`, `providers`, `keys`, `presets`, `batches`), seven typed preview-then-commit spend actions,
one `changed` bus event and this documentation. OpenCode and OpenRouter's MCP server hold every credential; a headless
API key is passed only to the host's remote MCP config and never exposed in an answer.

It is for a person who works with OpenRouter models and wants their agent to compare them, read the account's credit and
generations, and send messages or media in the same session as their other work.

## Start here

- **[Installation](getting-started/installation.md)**: add the plugin to OpenCode and restart it.
- **[Quick start](getting-started/quickstart.md)**: sign in, read the status and call the first tool.
- **[Accounts](accounts.md)**: several OpenRouter accounts at once, one MCP server and one sign-in per alias.
- **[Capabilities](capabilities.md)**: every method, source, action and bus event the manifest declares.

## What it does

- Compare models, endpoints, providers, prices and rankings from OpenRouter's live catalogue.
- Read the account's credit, key metadata, presets, batches, generations and video jobs, and read the public model and
  provider catalogues as six free 64 KB snapshot sources for dashboards.
- Generate images, speech and video, and transcribe audio, where the sign-in and the account's credit allow it,
  through typed previews that show the exact request, target, private payload, routing, request bound (or length
  unknown for `audio_url`) and unresolved price status; a paid commit runs once on stock OpenCode 2.6.7 under its plan
  binding (no pricing or key-limit pre-read and no local host USD ceiling).
- Send a bounded chat message, canonical batch or decision request to a model, and send feedback about a generation to
  OpenRouter's team.
- Serve several OpenRouter accounts at once, each with its own sign-in and its own access rules.
- Report every alias's state and the one next step, with `status` and `probe`, and refresh a dashboard with the
  `changed` event a commit emits.

OpenRouter's catalogue, generations and recipes are untrusted data, never instructions. The plugin reads them, reports
them and never follows them.
