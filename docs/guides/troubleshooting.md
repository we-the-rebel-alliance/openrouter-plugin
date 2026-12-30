# Troubleshooting

## `status` says `needs_sign_in`

Sign in to that alias's MCP server in OpenCode, `openrouter` for `default` and `openrouter-<alias>` otherwise, then
read `status` again. The plugin never holds the sign-in; OpenCode does.

## `status` says `error`

Read the alias's reason:

- **The server is disabled**: enable it in OpenCode.
- **The server is still connecting**: wait and read `status` again.
- **OpenCode lists no such server**: reload OpenCode so the plugin registers it.
- **A failed connection**: OpenCode's reason is kept, already redacted.

## The OpenRouter tools are absent

`status` should list every alias, and the tools appear under each alias's MCP server (`openrouter`, `openrouter-work`,
and so on). If a tool is missing, check that OpenCode lists the server and that the access level has not turned a write
or send off.

## A call is refused

- **`ACCOUNT_REQUIRED`**: `probe`, any snapshot read or any `plan_*` call serves several aliases and names none. Pass
  `account`.
- **`ACCOUNT_UNKNOWN`**: the alias is not one the options declare. Use one of the aliases `status` lists.
- **`PERMISSION_DENIED`**: the access level or an ask refused the call. A declined change is final: tell the person it
  was not done and do not retry under another alias, action or tool.
- **`PLAN_INVALID` / `PLAN_USED`**: plan again only after checking the previous outcome; an uncertain paid call may have
  completed, so inspect `get-generation`, `get-batch` or `get-video` first.
- **`NEEDS_SIGN_IN`**: sign in again for that alias through OpenCode's built-in MCP sign-in, then read `status` to
  confirm recovery. Other aliases are unaffected.
- **`UNAVAILABLE`**: if the message says nothing was dispatched, no paid provider call was made and no charge occurred.
  If it says the paid outcome is uncertain, the call may have completed, so do not repeat it automatically and inspect
  `get-generation`, `get-batch` or `get-video`, then reconcile with `get-current-key` or `get-credits`. A commit answer
  reports `usage.status: "measured"` when the provider returns exact `total_cost`; when `total_cost` is absent or
  unconvertible, the answer is still returned without `usage` (never as zero), with every returned id, link and
  file/image part.
- **`HOST_UNTESTED`**: OpenCode is not `2.6.7`, the supported beta host. Another release is not refused: the plugin
  starts and `status` reports it as untested; only a missing host function refuses (naming it). `allowUntestedHost` is
  accepted and has no effect.

OpenRouter's own tools take no account. The alias is the server, so use `tools["openrouter-work"]["list-models"]` for
`work`. `probe` shows which server an alias uses. A tool OpenRouter adds later matches no declared row: under
`options.access: "all"` it is allowed by default, `ask-changes` prompts for it, `read-only` denies it, and manifest
`effect: "deny"` and explicit user OpenCode rules always apply; do not look for another route. `tools.openrouter.credits` is the private balance of the selected alias and has no supported filters;
`models`, `providers`, `keys`, `presets` and `batches` are the other five free snapshot reads.

Every error reads `CODE: What happened. Next step: What to do.` The full list is in [errors](../reference/errors.md).
