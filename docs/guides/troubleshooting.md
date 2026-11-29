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

- **`ACCOUNT_REQUIRED`**: `probe` serves several aliases and the call names none. Pass `account`.
- **`ACCOUNT_UNKNOWN`**: the alias is not one the options declare. Use one of the aliases `status` lists.
- **`PERMISSION_DENIED`**: the access level or an ask refused the call.
- **`NEEDS_SIGN_IN`**: sign in again.
- **`UNAVAILABLE`**: the MCP server did not answer.
- **`HOST_UNTESTED`**: OpenCode is outside `>=2.4.1 <2.5.0`. Install the tested release, or set `allowUntestedHost`
  only when you accept an untested host.

OpenRouter's own tools take no account. The alias is the server, so use `tools["openrouter-work"]["<tool>"]` for
`work`. `probe` shows which server an alias uses.

Every error reads `CODE: What happened. Next step: What to do.` The full list is in [errors](../reference/errors.md).
