# Installation

## What you need

- **OpenCode 2.6.7.** The plugin is made for `2.6.7`. Another OpenCode release is not refused: it starts and `status`
  reports it as untested. Only a missing host function refuses, and names it. `allowUntestedHost` is accepted and has no
  effect.
- **An OpenRouter account.** Reads of the public catalogue need a sign-in. The tools that run inference or create media
  also need credit on the account.
- **Node 24 only to build from source.** A consumer installs the committed `dist/index.js`, so no build step runs in
  OpenCode.

## Install

```sh
opencode plugin add github:we-the-rebel-alliance/openrouter-plugin#v0.0.0-beta.2
```

Restart OpenCode so the plugin's setup runs. It registers one MCP server named `openrouter` for the default account.
The first sign-in is in [the quick start](quickstart.md).

## Configure by hand

An `opencode.json` entry does the same, and is where named accounts are added:

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/openrouter-plugin#v0.0.0-beta.2",
      "options": {
        "access": "ask-changes"
      }
    }
  ]
}
```

The options are in [configuration](../configuration.md). The plugin stores no credential; OAuth sign-in belongs to
OpenRouter's hosted MCP server and is collected by OpenCode's own sign-in. A headless deployment may configure a static
key through `accounts.<alias>.credential` or `apiKeyEnv`, which passes only to the host's remote MCP config with
`oauth: false` and never enters tool input, an answer, status or log.

## Check the install

After the restart, ask the agent for `tools.openrouter.status`. It names the plugin's version, the OpenCode host and
every alias, each `ready`, `needs_sign_in` or `error`. A `needs_sign_in` alias is the next step.
