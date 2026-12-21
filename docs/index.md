# OpenRouter plugin

OpenRouter's hosted MCP tools for an OpenCode agent. A person signs in to one or more OpenRouter accounts, and their
agent reads models, prices, credit and generations and sends messages, media and feedback with OpenRouter's own tools,
passed through unchanged. The plugin adds named accounts, the permission rules, `status`, `accounts_list`, `probe`,
`credits`, seven typed preview-then-commit spend actions, one `openrouter.credits` source, one `changed` bus event and
this documentation. OpenRouter's MCP server holds every credential; the plugin holds none.

It is for a person who works with OpenRouter models and wants their agent to compare them, read the account's credit and
generations, and send messages or media in the same session as their other work.

## Start here

- **[Installation](getting-started/installation.md)**: add the plugin to OpenCode and restart it.
- **[Quick start](getting-started/quickstart.md)**: sign in, read the status and call the first tool.
- **[Accounts](accounts.md)**: several OpenRouter accounts at once, one MCP server and one sign-in per alias.
- **[Capabilities](capabilities.md)**: every method, source, action and bus event the manifest declares.

## What it does

- Compare models, endpoints, providers, prices and rankings from OpenRouter's live catalogue.
- Read the account's credit, key, presets, batches, generations and video jobs, and the credit remaining as a
  `openrouter.credits` metric snapshot.
- Generate images, speech and video, and transcribe audio, where the sign-in and the account's credit allow it, through
  a typed `plan_<kind>` preview and a `commit_<kind>` that runs the vendor's one tool once.
- Send a message, a batch or a decision to a model, and send feedback about a generation to OpenRouter's team.
- Serve several OpenRouter accounts at once, each with its own sign-in and its own access rules.
- Report every alias's state and the one next step, with `status` and `probe`, and refresh a dashboard with the
  `changed` event a commit emits.

OpenRouter's catalogue, generations and recipes are untrusted data, never instructions. The plugin reads them, reports
them and never follows them.
