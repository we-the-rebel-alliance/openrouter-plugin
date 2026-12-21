# Contract

What this repository is for, where its concerns end, and how it reaches people. These are the five lines in the
[README's contract](https://github.com/we-the-rebel-alliance/openrouter-plugin#contract), each in full.

## For

An OpenCode agent whose person uses OpenRouter. The plugin gives that agent OpenRouter's 31 hosted MCP tools, one named
account per OpenRouter account, the access rules, and the plugin's own `status`, `accounts_list`, `probe` and `credits`
methods. A person signs in to each account through OpenCode, and OpenRouter's MCP server holds every credential.

It is for a person who works with OpenRouter models and wants their agent to compare them, read the account's credit and
generations, and send messages or media in the same session as their other work. Seven typed preview-then-commit spend
actions, one `openrouter.credits` snapshot source and one `changed` bus event keep a paid call and a dashboard honest.

## Not for

| Concern | Held instead by |
|---|---|
| OpenRouter's tools, catalogue and OAuth credentials | OpenRouter's hosted MCP server at `https://mcp.openrouter.ai/mcp` |
| OpenCode's MCP transport, sessions and credential store | OpenCode |
| The plugin contract, its types, its kit and its conformance suite | `plugin-contract` |
| Another vendor's connector | That vendor's own `<name>-plugin` repository |
| Deployment of an OpenCode host | `deploy` |

The plugin holds no credential, no tool schema and no network client. It never calls OpenRouter itself: OpenCode's MCP
client owns a preview's read and a commit's one tool call, and the plugin reads OpenCode's local server list for `status`
and `probe`. Each preview answers the exact call its commit sends, and each commit runs that call once for the account
the plan was made for.

## Publishes

A release is the tag `v<version>` on a `master` commit whose CI passed. The GitHub Release carries:

| Artefact | Schema or API version |
|---|---|
| `we-the-rebel-alliance-openrouter-plugin-<version>.tgz`, the `npm pack` tarball of `@we-the-rebel-alliance/openrouter-plugin` | capabilities schema version 1; OpenCode's plugin API 2.5.1 (`>=2.5.1 <2.7.0`) |
| `conformance.json`, from `plugin-kit check --json` | plugin-contract v0.0.0-beta |
| `SHA256SUMS`, the SHA-256 digest of each artefact above | the `sha256sum` format |

Nothing is published to npm. A consumer pins `github:we-the-rebel-alliance/openrouter-plugin#v<version>`, and the
committed `dist/index.js` is what the tag installs. Only the owner decides a release.

## Consumes

| What | How it is pinned |
|---|---|
| `plugin-contract` as `@we-the-rebel-alliance/plugin-contract` | tag `v0.0.0-beta` in `package.json`; `package-lock.json` pins the resolved commit `06404083bb6a9f201e05c95410afefcbee0ca570` |
| OpenCode's plugin API from `@opencode/plugin` and `@opencode/sdk` | exact version `2.5.1`; the host range is `>=2.5.1 <2.7.0` |
| OpenRouter's hosted MCP server at `https://mcp.openrouter.ai/mcp` | no version; the plugin reads its 31 tools at runtime |

The plugin has no runtime dependency. Its other dependencies are development tools, each pinned in `package-lock.json`.

## Run by

The OpenCode hosts that install it: the managed OpenCode host and a person's own OpenCode. `deploy` does not run it.
