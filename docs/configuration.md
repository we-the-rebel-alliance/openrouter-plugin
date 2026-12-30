# Configuration

The options and their defaults, generated from `capabilities.options`.

<!-- generated:configuration -->
| Option | Type | Default | Description |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `"all"` | How much the plugin's methods may do. |
| `accounts` | object | none | One profile per account alias; empty uses OpenCode sign-in, or configure credential, apiKeyEnv or oauth. |
| `oauth` | object | none | Default OAuth redirect and metadata overrides for remote or hosted OpenCode instances. |
| `allowUntestedHost` | boolean | `false` | Accepted and has no effect. The plugin starts on any OpenCode version; status reports versions other than 2.6.7 as untested. |
<!-- /generated:configuration -->

## Examples

Two aliases, with changes asking first:

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/openrouter-plugin#v0.0.11",
      "options": {
        "access": "ask-changes",
        "accounts": { "work": {}, "personal": {} },
        "allowUntestedHost": false
      }
    }
  ]
}
```

- `access` sets the generated permission rules. Permissions are allow-by-default under `all`; `ask-changes` asks before
  every mutating method or pass-through tool, `read-only` denies mutating calls, and explicit user OpenCode rules,
  operator policies and `effect: "deny"` always apply. Reads and previews run at every level; the seven action-backed raw
  paid MCP tools and the seven spend commits follow the same access table, and a commit's fresh inner call id runs
  without a second question.
- `accounts` maps each alias to a profile: `{}` for OpenCode's own MCP sign-in, `oauth` for per-alias redirect and
  metadata overrides, or `credential` / `apiKeyEnv` for host-configured headless API-key auth. `credential` is a
  descriptor ({ `"kind": "env", "name": "OPENROUTER_API_KEY" }` or { `"kind": "pasted", "value": "..."` }); `apiKeyEnv`
  names an environment variable. The plugin passes a resolved key only to the host's remote MCP config with
  `oauth: false` and a Bearer header, never to a tool input, answer, status or log. The alias names the OpenCode MCP
  server, `openrouter` for `default` and `openrouter-<alias>` otherwise.
- `oauth` sets default `redirectUri`, `callbackPort` and `authServerMetadataUrl` overrides (legacy snake_case
  `redirect_uri`, `callback_port` and `auth_server_metadata_url` are also accepted) for hosted or remote
  OpenCode instances.
- `allowUntestedHost` is accepted and has no effect. The plugin is made for OpenCode 2.6.7; another release is not
  refused: it starts and `status` reports it as untested. Only a missing host function refuses, and names it.

## Spending

Seven typed spend actions accept requests with a hard, measurable request bound (or state length unknown for `audio_url`
transcription and unbounded batches) and disclose an unresolved price status; the decision action states an
input-character bound. Direct paid MCP tools follow the access table: allow-by-default under `all`, ask under
`ask-changes` and denied under `read-only`. On stock OpenCode 2.6.7, every typed commit runs once under its plan binding
with no pricing or key-limit pre-read and no local host USD ceiling; a host-signed grant path stays strictly USD-bounded.
Under `ask-changes` every spend commit asks first; under `all` it is allowed by default and `read-only` denies it. See
[spending](guides/spending.md).
