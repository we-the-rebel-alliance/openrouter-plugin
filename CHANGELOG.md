# Changelog

- Unreleased: `plugin-contract` moves to `v0.5.0`, commit `998140ecede77730e394dbde4dbdbc5fdb253557`, passing `{ telemetry: { version } }` to `register(...)`.

## 0.0.3 (2026-12-08)

Moves the plugin to OpenCode 2.4.5 and plugin-contract v0.4.3. It also ships the `v0.0.0` wave that master carried
unreleased: one tools-only connector over OpenRouter's hosted MCP server, named accounts, the access rules and four
skills.

- **OpenCode 2.4.5:** `@opencode/plugin` and `@opencode/sdk` move from 2.4.1 to 2.4.5, and
  `capabilities.plugin.host.tested` names `2.4.5`. The host range stays `>=2.4.1 <2.5.0`, so a 2.4.1 install still
  starts. CI sets `NODE_EXTRA_CA_CERTS` to the runner's CA bundle because the `boxd-public` runner intercepts TLS.
- **plugin-contract v0.4.3:** the pin moves from `v0.4.0` to `v0.4.3`, commit
  `a1c2ddc6f4337d061285081cb70a884ce8891f90`, over `git+https://`. That wave trusts RPC output schemas with `pattern`
  keywords (0.4.1), makes a declined change final (0.4.2, P0-4), names a commit `commit_<action>` (0.4.2, P1-3, a
  convention), keeps a `share_*` method that only previews as class `read` (0.4.3) and adds `AutomationApi.run` for
  2.4.5. `PERMISSION_DENIED` now states the refusal is final, and the generated tables write `none` in an empty cell
  instead of an em dash. The plugin declares no action, so its manifest is unchanged by the convention.
- **The `v0.0.0` wave, uncommitted to a release until now:** one MCP server per alias (`openrouter`, `openrouter-work`,
  `openrouter-personal`), each signed in through OpenCode's MCP OAuth with no credential of the plugin's own; all 31
  hosted tools classified, with seven that spend credit marked `effect: "ask"`; four skills; and self-hosted OpenMono
  and Inter with the MkDocs theme's font loader off.
- **The reusable workflows:** `reusable-plugin-ci.yml` and `reusable-plugin-release.yml` pin `.github` at
  `9845d9676dc7424f09171cec82ebefa97e77b88a`.
- **The version is read, not restated:** the status, manifest, telemetry and pack tests read `manifest.ts` or
  `package.json`, so the next bump changes one line.
- `package.json`, `package-lock.json`, the built `dist/index.js`, `NOTICE`, `fixtures/conformance.json` and this
  changelog name version 0.0.3.

## 0.0.0 (2026-12-06)

The plugin restarts at 0.0.0 on the plugins wave. It is one tools-only connector on plugin-contract v0.4.0: OpenRouter's
hosted MCP server at `https://mcp.openrouter.ai/mcp` owns the 31 tools and every credential, and the plugin adds named
accounts, the access rules, `status`, `probe`, four skills and this documentation.

- **The contract pin moves to the wave release.** `package.json` pins `@we-the-rebel-alliance/plugin-contract` at
  `v0.4.0` over `git+https://`, `package-lock.json` resolves commit `842ab9885458dc39c6264066802e19542062bbd2`, and
  `dist/index.js` is rebuilt from it. The plugin declares no action, so its manifest is unchanged and v0.4.0's additive
  action metadata adds no field.
- **One MCP server per alias.** `openrouter` is the default account, `openrouter-work` and `openrouter-personal` are two
  more, and each signs in through OpenCode's MCP OAuth. The plugin holds no credential of its own.
- **Every tool is classified.** The manifest names all 31 pass-through tools: 23 reads (two recipes ask), four writes
  that bill, and four sends. Seven tools spend the account's credit, and every billed or sending tool carries
  `effect: "ask"`; `mcp:*` is class `write` with `effect: "ask"`, so a tool OpenRouter adds later never runs unasked.
- **No actions or sources.** Contract decision D12 (`plugin-contract#74`) holds that a tools-only plugin over a vendor's
  MCP server declares no `sources` and no `actions`: `register` has no handler for an `mcp:` method, and the vendor owns
  the preview and commit. The write classes and `effect: "ask"` carry that meaning instead. A pass-through action shape
  waits on a plugin-contract release and the owner's word.
- **Self-hosted typefaces.** The documentation sets code in OpenMono 1.001 and text in Inter 4.1, both kept in
  `docs/fonts/` with their `OFL.txt` and a pinned `ATTRIBUTION.md`, and the MkDocs theme loads no face from another host.
- **Brand guard.** `scripts/check-brand.mjs` reads every tracked and untracked file and every path, and fails on one
  product name. The committed bundle carries the contract's exported sign-in brand twice until the contract stops
  exporting it, and the guard holds that count.
- **Release.** The release workflow calls `reusable-plugin-release.yml` at the organisation's reviewed commit, with
  `runner: boxd-public` and `contents: write`. The Release carries the tarball, `conformance.json` and bare-filename
  `SHA256SUMS`, and nothing is published to npm.
- **CI.** The reusable plugin CI runs the code gate, the docs build, actionlint and the OpenCode 2.4.1 install smoke
  test. Two local jobs prove the built site carries its faces and asks no font host, and that the brand guard fails on
  a planted name; `ci` needs both.
