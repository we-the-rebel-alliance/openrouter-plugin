# Testing

The tests use Node 24's own test runner. `npm run check` runs the whole gate, and each suite also runs on its own.

## The suites

| Command | What it proves |
|---|---|
| `npm run lint` | `@biomejs/biome` finds no lint problem |
| `npm run typecheck` | the sources and tests typecheck under strict settings |
| `npm run bundle` | `dist/index.js` is rebuilt from `src/index.ts` with esbuild; the result is committed |
| `npm test` | the manifest, accounts, provider, probe, status, skills, fixture and real-host tests pass |
| `npm run test:pack` | the tarball's contents, and that its `./server` entry loads beside `@opencode/plugin` 2.5.1 |
| `plugin-kit check` | conformance T0 and T1, the generated doc files, the forbidden patterns and no bundled kit |
| `plugin-kit docs --check` | every generated doc section matches the manifest |

The unit tests are in `test/unit/`, the recorded conformance fixture is replayed in `test/fixture/`, and the built entry
is loaded in the embedded OpenCode 2.5.1 host in `test/host/`. The pack test is in `test/pack/`.

`test/unit/policy.test.ts` reads the rules the manifest generates and proves that `send-feedback` answers `ask` for every
alias under `access: "all"`, so OpenCode asks before the tool runs and no agent can send feedback silently.

## The committed bundle

`dist/index.js` is committed because a git dependency with a build script cannot be prepared inside OpenCode 2.5.1.
`npm run bundle` rebuilds it, and CI runs `npm run bundle && git diff --exit-code dist/` to fail when the committed
bundle is stale. Run `npm run bundle` before `npm run test:pack` or the host tests on their own, because both read
`dist/`.

## A new capability

A new method starts in `package.json` `capabilities`, then its handler if the plugin owns it, then its tests, then
`plugin-kit docs`, then `plugin-kit check`. An OpenRouter tool is declared as an `mcp:<tool>` row and has no handler.
Every capability has tests, including its negative cases. [CONTRIBUTING.md](https://github.com/we-the-rebel-alliance/openrouter-plugin/blob/master/CONTRIBUTING.md)
has the full rule.
