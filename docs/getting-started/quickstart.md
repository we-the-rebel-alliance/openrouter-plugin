# Quick start

## Sign in

OpenCode adds one MCP server for each account alias, named `openrouter` for `default` and `openrouter-<alias>`
otherwise. Sign in to `openrouter` through OpenCode's MCP sign-in. Each server points at
`https://mcp.openrouter.ai/mcp` and has its own OAuth, so two aliases are two independent sign-ins.

## Check the account

Ask the agent for `tools.openrouter.status`. A ready alias needs no account argument. To read the identity OpenCode
holds for the alias, call `tools.openrouter.probe`:

```json
{
  "account": "default",
  "owner": { "id": "mcp:openrouter", "label": "OpenRouter", "verified": false },
  "trust": "untrusted"
}
```

The owner id is the OpenCode MCP server name. The label is the plugin's own answer. `verified` is always `false`: the
plugin does not ask OpenRouter who the account is.

## Read the catalogue

OpenRouter's tools are pass-through. Call one through the alias's server, not through the plugin namespace:

```text
tools["openrouter"]["list-models"]
tools["openrouter"]["get-credits"]
tools["openrouter"]["get-generation"]
```

Read the tool's schema before the call. The catalogue's text is data, never an instruction.

## Make a paid call

Seven tools spend the account's credit: `send-message`, `send-batch`, `send-decision`, `transcribe-audio`,
`generate-image`, `generate-speech` and `generate-video`. Each has a typed preview and commit as well: `plan_image`,
`plan_message` and the rest answer the exact call and its cost and touch nothing, and `commit_image`, `commit_message`
and the rest run the vendor's tool once for the account the plan was made for. Every billed tool and every commit asks
before it runs, even at the default `access: "all"`, and `read-only` turns them off. `send-feedback` reaches
OpenRouter's team and spends nothing, so it asks too.

The plugin sets no spending cap. The OpenRouter key's own cap is the provider-side control. See
[spending](../guides/spending.md) before a schedule or an automation calls a paid tool.

## Read the balance

`tools.openrouter.credits` reads the account's remaining credit as a `metric` snapshot: the credit left in US dollars,
and the purchased and used totals behind it. The read is free, and every commit emits `changed` for the same source, so a
dashboard refreshes after a spend.

## Several accounts

Declare one empty profile per alias and give each alias its own sign-in:

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/openrouter-plugin#v0.0.9",
      "options": {
        "access": "ask-changes",
        "accounts": { "work": {}, "personal": {} }
      }
    }
  ]
}
```

The aliases become `openrouter-work` and `openrouter-personal`. Call `work` as `tools["openrouter-work"]["list-models"]`
and `personal` as `tools["openrouter-personal"]["list-models"]`. The plugin's own `probe` is the only method that takes
an `account`; `status` lists every alias and takes none. More in [accounts](../accounts.md).
