# CI

Three workflows run on the organisation's own runners. Every job asks for `boxd-public` by name; a pull request from a
fork waits for approval before it runs there.

## `ci.yml`

| Job | Does |
|---|---|
| `plugin` | calls `reusable-plugin-ci.yml` from `we-the-rebel-alliance/.github`, pinned to the reviewed commit: the code gate, the docs build, actionlint and an OpenCode 2.4.1 install smoke test |
| `pack` | `npm ci --ignore-scripts`, `npm run bundle`, then the pack test, the one step of `npm run check` the reusable check does not run |
| `ci` | passes only when both jobs above passed |

`ci` is the one check the branch rule requires. It carries `if: always()` and fails when any job in its `needs` did not
succeed, so a red `plugin` or `pack` job fails the required check. The workflow also runs on `merge_group`, so a merge
queue waits for the same gate, and its concurrency group cancels a superseded pull request run but never a push to
`master`.

The reusable `check` job runs Node 24 and `npm ci --ignore-scripts`, `npm run lint`, `npm run typecheck`,
`npm run bundle && git diff --exit-code dist/`, `npm test`, `npx --no-install plugin-kit check` and
`npx --no-install plugin-kit docs --check`.

## What the gate runs

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm run bundle && git diff --exit-code dist/
npm test
npm run test:pack
npx plugin-kit docs --check
npx plugin-kit check
```

The same commands run locally. See [testing](testing.md) for each suite.

## The docs site

`.github/workflows/docs.yml` calls `reusable-docs-publish.yml` from the same repository and commit. It builds the site
and publishes it to GitHub Pages from a push to `master`; a manual run on another branch builds and stops. Turning
Pages on is a repository setting.

Build the site locally with the pinned requirements:

```sh
python3 -m venv .venv && .venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

The source is `mkdocs.yml` and the pages under `docs/`.
