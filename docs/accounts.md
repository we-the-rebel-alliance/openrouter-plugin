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
`https://mcp.openrouter.ai/mcp` and each using OpenCode's own MCP OAuth.

OpenCode's built-in sign-in collects and stores the OAuth credential; the plugin defines no custom auth method and
accepts no key in tool input. Open `/mcps`, choose the alias's server (`openrouter` or `openrouter-<alias>`) and sign in,
or run `opencode mcp auth openrouter-work`. `probe`, `accounts_list` and `status` report only
non-secret server or connection metadata and never a key or token.

For headless deployments where OAuth expiry is unsuitable, configure a static OpenRouter API key through the host's
remote MCP config, which the stock 2.6.7 host supports with `oauth: false` and a Bearer header: set
`accounts.<alias>.credential` to `{ "kind": "env", "name": "OPENROUTER_API_KEY" }` or
`{ "kind": "pasted", "value": "..." }`, or set `accounts.<alias>.apiKeyEnv` to an environment variable name. The key is
resolved from the environment or the descriptor, passed only to the host's server config, and never returned in a
preview, commit, status, error, fixture or log. Never paste a key into chat or tool input.

For remote or hosted OpenCode instances that use browser OAuth, set `oauth.redirectUri` (with `oauth.callbackPort`
for `https:`) or `oauth.authServerMetadataUrl`, globally or per alias under `accounts.<alias>.oauth` (legacy snake_case
`redirect_uri`, `callback_port` and `auth_server_metadata_url` are also accepted). These are
redirect and metadata settings only, not credentials.

## Picking an account

`probe`, every snapshot read (`credits`, `models`, `providers`, `keys`, `presets`, `batches`) and every `plan_*` method
take an optional `account`; `status`, `accounts_list` and every `commit_*` take none, and OpenRouter's pass-through tools
never take one: the alias is a separate MCP server, so `default` is
`tools["openrouter"]["<tool>"]` and `work` is `tools["openrouter-work"]["<tool>"]`. A `commit_*` resolves its account from
the plan its `plan_*` preview answered, so a plan made for `work` is refused by `personal`.

With one alias, omitting `account` resolves that alias; with two aliases and no account the optional-account methods are
refused with `ACCOUNT_REQUIRED`, whose next step lists the aliases. An alias the plugin does not serve is
`ACCOUNT_UNKNOWN`.

Pass-through reads and `send-feedback` keep their own permission action per alias, `<server>_<tool>`: a rule for
`openrouter-work` never reaches a tool on `openrouter-personal`. Under `options.access: "all"` non-denied methods are
allowed by default; `ask-changes` prompts for mutating and undeclared calls, `read-only` denies them, and manifest
`effect: "deny"` and explicit user OpenCode rules always apply.

## What `probe` answers

`probe({ account, source? })` answers OpenCode's own connection identity for the alias and names the source, defaulting
to `credits`:

```json
{
  "source": "credits",
  "account": "work",
  "owner": { "id": "mcp:openrouter-work", "label": "OpenRouter (work)", "verified": false },
  "trust": "untrusted"
}
```

The owner id is the OpenCode MCP server name, not a provider account id. The `label` is the plugin's own answer, built
from the alias: OpenCode's MCP config has no display field and its server list shows only the name. `verified` is always
`false`: the plugin does not ask OpenRouter who the account is. `probe` reads no catalogue content, returns no credential
and claims no provider scopes; OpenCode and the host-owned sign-in show the requested and verified scopes, and unknown
scope text stays visible. If OpenCode lists no server for the alias, it refuses with `UNAVAILABLE` and a next step.

The plugin requests no OpenCode scope of its own and never widens OpenRouter's MCP OAuth scopes. A wrong-account
callback, a mismatched alias observation or a credential replaced on one alias is not silently accepted as another
alias: the host asks for fresh verification and the plugin's `status` and `probe` continue to name each alias's own MCP
server. Signing in again on one alias recovers that alias without changing the others.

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
replaced. The plugin-level state is `error` when registering the accounts or reading the agent or server list failed, or
while a server is still connecting; else `needs_sign_in` when an alias does, else `ready`. Any other `error` of an alias
is reported in its entry alone, with its reason.
`accounts_list` returns every configured alias with its server, non-secret connection id and label as OpenCode reports
them, and `active` state without mutating credentials. The six snapshot sources are read whole for the selected alias and
have no supported filters or params, so one alias's data never answers for another. `openrouter.credits`, `keys`,
`presets` and `batches` are private account data; `models` and `providers` are public catalogue tables. `openrouter.keys`
never carries a key secret or hash.

The production sidecar `presentation.v1.json` carries provider artwork and account copy only. A deployment supplies its
own host brand at render time; neutral and alternate-brand screen fixtures live in `fixtures/beta/screens.json` and
contain no real account or credential.
