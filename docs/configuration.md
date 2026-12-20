# Configuration

The options and their defaults, generated from `capabilities.options`.

<!-- generated:configuration -->
| Option | Type | Default | Description |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `"all"` | How much the plugin's methods may do. |
| `accounts` | object | none | One profile per account alias; empty uses OpenCode sign-in, or configure credential, apiKeyEnv or oauth. |
| `oauth` | object | none | Default OAuth redirect and metadata overrides for remote or hosted OpenCode instances. |
| `allowUntestedHost` | boolean | `false` | Start outside the tested OpenCode range. |
<!-- /generated:configuration -->

## Examples

Two aliases, with changes asking first:

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/openrouter-plugin#v0.0.8",
      "options": {
        "access": "ask-changes",
        "accounts": { "work": {}, "personal": {} },
        "allowUntestedHost": false
      }
    }
  ]
}
```

- `access` is the ceiling: reads run at every level; every reviewed write or send asks before it runs at `all` and
  `ask-changes` and is off under `read-only`; the two recipe reads ask at every level.
- `accounts` maps each alias to a profile: `{}` for default OpenCode sign-in (browser OAuth or the `/connect` API-key
  method), or `credential` / `apiKeyEnv` for non-expiring API-key auth, or `oauth` for per-alias redirect/metadata
  overrides. The alias names the OpenCode MCP server, `openrouter` for `default` and `openrouter-<alias>` otherwise.
- `oauth` sets default `redirect_uri`, `callback_port` and `auth_server_metadata_url` overrides for hosted or remote
  OpenCode instances.
- `allowUntestedHost` starts the plugin outside `>=2.5.1 <2.7.0`. Leave it `false`: the plugin refuses an untested host
  with `HOST_UNTESTED` and a next step.

## Spending

The plugin has no budget option and sets no spending cap. Seven tools bill the account's OpenRouter credit, and the
OpenRouter key's own cap is the provider-side control for the usage it covers. Even under the default `access: "all"`,
every spending or sending call asks first; `read-only` turns them off.
