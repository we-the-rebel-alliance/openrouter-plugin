# Contributing

This repository is an OpenCode plugin on [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) v0.
The contract is
[docs/reference/contract.md](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/docs/reference/contract.md),
the bar for every plugin repository is
[docs/reference/plugin-standard.md](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/docs/reference/plugin-standard.md),
and [AGENTS.md](AGENTS.md) is the working guide.

## Set up and check

You need Node 24.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` runs the whole gate:

| Step | What it proves |
|---|---|
| `npm run lint` | `@biomejs/biome` finds no lint problem |
| `npm run check:brand` | `scripts/check-brand.mjs` finds no product name in a file or a path |
| `npm run typecheck` | the sources and tests typecheck under strict settings |
| `npm run bundle` | `dist/index.js` is rebuilt from `src/index.ts` with esbuild; the result is committed |
| `npm test` | the manifest, accounts, provider, probe, fixture and real-host skills, parity and MCP tests pass |
| `npm run test:pack` | the tarball's contents, and that its `./server` entry loads beside `@opencode/plugin` 2.6.4 |
| `plugin-kit check` | conformance T0 and T1, the doc file set, the forbidden patterns and no bundled kit |
| `plugin-kit docs --check` | every generated doc section matches the manifest |

Build the docs site as CI does:

```sh
python3 -m venv .venv && .venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

CI calls the organisation's reusable plugin CI in the `plugin` job and runs the pack test in `pack`; the required `ci`
job needs both. `dist/index.js` is committed: `npm run bundle` rebuilds it, and CI runs
`npm run bundle && git diff --exit-code dist/` to fail when the committed bundle is stale. To run `npm run test:pack`
or the host skills test on its own, run `npm run bundle` first, because both read `dist/`.

## The contract pin

`package.json` pins the contract to its release tag,
`git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.0.0-beta`, and moves the pin with the contract's
release. Never copy a contract module into this repository.

The committed `package-lock.json` records the contract's repository over `git+https`, so a fresh `npm ci` needs no SSH
key. Keep it that way; CI also rewrites an `ssh://git@github.com/` URL to HTTPS for an older lockfile.

## Pull requests

One change per pull request, based on `master`, with a conventional commit (`feat:`, `fix:`, `docs:`, `chore:`). The
pull request says what changed and why, the contract section it implements, and the exact `npm run check` result.

A new method starts in `package.json` `capabilities`, then its handler if the plugin owns it, then its tests, then
`npx plugin-kit docs`, then `npx plugin-kit check`. An OpenRouter tool is declared as an `mcp:<tool>` row and has no
handler. Every capability has tests, including its negative cases.

## Pass-through tools, and the plugin's own actions

OpenRouter's 31 tools are pass-through `mcp:` methods. A pass-through `mcp:` method has no handler (the contract's
`register` refuses one) and takes no `account` input, so it cannot be a `sources` read or an `actions` preview/commit.

The plugin's own methods are the exception: `status`, `accounts_list`, `probe`, the free `credits` snapshot read, and the
seven spend pairs `plan_<kind>` and `commit_<kind>`. A preview is a read that writes nothing and calls neither OpenRouter
nor its MCP server; a commit takes only `{ planId }`, resolves its account from the plan the register kept, re-validates
the plan's own values, and runs the vendor's one tool once. The commits carry `effect: "ask"`, so a spend asks even at
`access: "all"` and is off under `read-only`, and the billed MCP rows keep their own `effect: "ask"` so a direct call is
fenced the same way. A commit emits `changed` for `openrouter.credits`, the source every spend action applies to.

`send-feedback` is not an action: it is neither paid nor a change to the person's own account, so it stays a pass-through
`send` with `effect: "ask"` and is never wrapped in a preview and a commit.

## Fixtures

`fixtures/conformance.json` is the plugin's evidence to the conformance kit. This repository has no live OpenRouter
account on the recording machine, so `scripts/record-fixture.mjs` records the plugin's own two-alias runtime and says so
in the file. Rebuild it with `npm run fixtures` after changing the accounts, the probe answer or the package version. If a
live account is available later, record it instead:

```sh
npx plugin-kit record --account work
npx plugin-kit record --account personal
```

`npx plugin-kit record` redacts credentials, emails, phone numbers and home directories before it writes.

The plugin has no cursor-bearing read, so the fixture records no cross-account cursor case. The kit reports that as
`accounts.cursors`; it is a known contract issue, not a case to invent.

## Releases

Releases are tags, not npm packages. A release is prepared in one pull request,
`chore(release): prepare vX.Y.Z`: the version in `package.json` and `package-lock.json`, the `CHANGELOG.md` section, and
`npx plugin-kit docs` if the manifest changed. The owner pushes the tag after `master`'s CI passed; the release workflow
checks the tag, builds, and creates the GitHub release with the packed tarball, the conformance report and `SHA256SUMS`.
