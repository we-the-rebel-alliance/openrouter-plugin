# Accounts

Several aliases at once, each signed in separately.

<!-- generated:accounts -->
Accounts are held by the **mcp** mechanism: the vendor's MCP server holds them.

| Field | Type | Required |
|---|---|---|
| `credential` | object | no |
| `apiKeyEnv` | string | no |
| `oauth` | object | no |
<!-- /generated:accounts -->

## Sign in

The mechanism is `mcp`: OpenRouter's hosted MCP server holds the account session. OpenCode adds one server per alias,
named `openrouter` for `default` and `openrouter-work` / `openrouter-personal` for the other aliases, each pointing at
`https://mcp.openrouter.ai/mcp`.

OpenRouter's browser OAuth flow issues a dedicated 7-day key with no refresh token. For environments that stay hibernated
for weeks without re-authenticating, two long-lived API-key paths are available:

- **In `/connect`:** choose **OpenRouter API key (does not expire)** on any OAuth alias and paste an OpenRouter API key
  (`sk-or-v1-…`). OpenCode keeps it with `expires: 0`, so it remains valid across VM hibernation.
- **In plugin options:** set `accounts.<alias>.credential` (`{ "kind": "env", "name": "OPENROUTER_API_KEY" }` or
  `{ "kind": "pasted", "value": "…" }`) or `accounts.<alias>.apiKeyEnv`. That registers the alias with `oauth: false` and
  a Bearer `Authorization` header.

For remote or hosted OpenCode instances that use browser OAuth, set `oauth.redirect_uri` (with `oauth.callback_port`
for `https:`) or `oauth.auth_server_metadata_url`, globally or per alias under `accounts.<alias>.oauth`.

## Picking an account

`probe`, `credits` and every `plan_*` method take an `account`; `status`, `accounts_list` and every `commit_*` take
none, and OpenRouter's pass-through tools never take one: the alias is a separate MCP server, so `default` is
`tools["openrouter"]["<tool>"]` and `work` is `tools["openrouter-work"]["<tool>"]`. A `commit_*` resolves its account from
the plan its `plan_*` preview answered, so a plan made for `work` is refused by `personal`.

Pass `account: "<alias>"` to `probe`. With two aliases and no account it is refused with `ACCOUNT_REQUIRED`, whose next
step lists the aliases; an alias the plugin does not serve is `ACCOUNT_UNKNOWN`.

Pass-through MCP tools keep their own permission action per alias, `<server>_<tool>`: a rule for `openrouter-work` never
reaches a tool on `openrouter-personal`.

## What `probe` answers

`probe({ account })` answers OpenCode's own connection identity for the alias:

```json
{
  "account": "work",
  "owner": { "id": "mcp:openrouter-work", "label": "OpenRouter (work)", "verified": false },
  "trust": "untrusted"
}
```

The owner id is the OpenCode MCP server name, not a provider account id. The `label` is the plugin's own answer, built
from the alias: OpenCode's MCP config has no display field and its server list shows only the name. `verified` is always
`false`: the plugin does not ask OpenRouter who the account is. `probe` reads no catalogue content and returns no
credential. If OpenCode lists no server for the alias, it refuses with `UNAVAILABLE` and a next step.

## Status

`status` lists every alias in the order the options name them, with `ready`, `needs_sign_in` or `error`, from what
OpenCode reports for that alias's server:

| OpenCode reports | `status` says |
|---|---|
| `connected` | `ready` |
| `needs_auth` | `needs_sign_in` |
| `failed` | `error`, with the redacted reason |
| `disabled` | `error`, "the server is disabled" |
| `pending` | `error`, "the server is still connecting" |
| no entry | `error`, "OpenCode lists no such server" |

A failure's reason is one line of at most 160 characters, with query values, bearer credentials and token-shaped words
replaced. The plugin-level state is `error` when registering the accounts or reading the agent or server list failed,
else `needs_sign_in` when an alias does, else `ready`; an alias's own `error` is reported in its entry, with its reason.
`accounts_list` returns every configured alias with its server, non-secret connection details and `active` state without
mutating active credentials; revoking or disconnecting one alias clears only that alias without affecting others.
