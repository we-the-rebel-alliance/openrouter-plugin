# Changelog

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
