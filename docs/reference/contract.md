# Contract

What this repository is for, where its concerns end, and how it reaches people. These are the five lines in the
[README's contract](https://github.com/we-the-rebel-alliance/openrouter-plugin#contract), each in full.

## For

An OpenCode agent whose person uses OpenRouter. The plugin gives that agent OpenRouter's 31 hosted MCP tools, one named
account per OpenRouter account, the access rules, and the plugin's own `status`, `accounts_list`, `probe` and `credits`
methods. A person signs in to each account through OpenCode's own MCP OAuth, which collects and holds the credential; a
headless deployment can configure a static key in the host's remote MCP server config without exposing it.

It is for a person who works with OpenRouter models and wants their agent to compare them, read the account's credit and
generations, and send bounded messages or media in the same session as their other work. Seven typed preview-then-commit
spend actions, one `openrouter.credits` snapshot source and one `changed` bus event keep a paid call and a dashboard
honest. Paid direct MCP tools ask every time through the shared MCP guard (the typed actions show more before the
person decides). On stock OpenCode 2.6.7, every typed commit runs once after the forced confirmation with no pricing or
key-limit pre-read and no local host USD ceiling; a host-signed grant path stays strictly USD-bounded.

## Not for

| Concern | Held instead by |
|---|---|
| OpenRouter's tools, catalogue and OAuth credentials | OpenRouter's hosted MCP server at `https://mcp.openrouter.ai/mcp` |
| OpenCode's MCP transport, sessions, credential store and static server config | OpenCode |
| The plugin contract, its types, its kit and its conformance suite | `plugin-contract` |
| Another vendor's connector | That vendor's own `<name>-plugin` repository |
| Deployment of an OpenCode host | `deploy` |

The plugin holds no credential store, no tool schema and no network client. It never calls OpenRouter itself: OpenCode's
MCP client owns tool transport, and the plugin reads OpenCode's local server list for `status` and `probe`. Each
preview answers the exact request, target, private payload fields, routing, request bound (or length unknown) and
unresolved price status its commit re-checks. On stock OpenCode 2.6.7, the commit runs OpenRouter's tool once after the
forced confirmation through the shared MCP guard's fresh inner call id.

## Publishes

`v0.0.0-beta.1` is a beta release for OpenCode 2.6.7. An annotated tag `v<version>` on a green commit of `master` starts
`release.yml`. The GitHub Release carries:

| Artefact | Schema or API version |
|---|---|
| `we-the-rebel-alliance-openrouter-plugin-<version>.tgz`, the `npm pack` tarball of `@we-the-rebel-alliance/openrouter-plugin` | capabilities schema version 2; OpenCode's plugin API 2.6.7 (exact host `2.6.7`, pending stock binary evidence) |
| `conformance.json`, from `plugin-kit check --json` | plugin-contract v0.0.0-beta.2 |
| `SHA256SUMS`, the SHA-256 digest of each artefact above | the `sha256sum` format |

Nothing is published to npm. A consumer pins `github:we-the-rebel-alliance/openrouter-plugin#v0.0.0-beta.1`, and the
committed `dist/index.js` is what the tag installs. Only the owner decides a release.

## Consumes

| What | How it is pinned |
|---|---|
| `@we-the-rebel-alliance/plugin-contract` v0.0.0-beta.2 | pinned at commit `e6eb2d0715665d27fbe5f921171c5de224d2c3bd` in `package-lock.json` |
| OpenCode's plugin API from `@opencode/plugin` and `@opencode/sdk` | exact version `2.6.7`; the supported host is exact `2.6.7` with `tested` empty pending stock binary evidence |
| OpenRouter's hosted MCP server at `https://mcp.openrouter.ai/mcp` | no version; the plugin reads its 31 tools at runtime |

The plugin has no runtime dependency. Its other dependencies are development tools, each pinned in `package-lock.json`.

## Run by

The OpenCode hosts that install it: the managed OpenCode host and a person's own OpenCode. `deploy` does not run it.
