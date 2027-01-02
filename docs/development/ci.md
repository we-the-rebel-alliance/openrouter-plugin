# CI

Three workflows run on the organisation's own runners. Every job asks for `boxd-public` by name; a pull request from a
fork waits for approval before it runs there.

## `ci.yml`

| Job | Does |
|---|---|
| `plugin` | calls `reusable-plugin-ci.yml` from `we-the-rebel-alliance/.github` at `master`, with `opencode-version: "2.6.7"`: the code gate, the docs build, actionlint and an OpenCode install smoke test |
| `pack` | `npm ci --ignore-scripts`, `npm run bundle`, then the pack test, the one step of `npm run check` the reusable check does not run |
| `brand` | runs `scripts/check-brand.mjs --self-test`, then the guard over every tracked and untracked file |
| `repo-check` | calls `reusable-repository-check-v2.yml` pinned to `1d5cdcc4ce63e6419b3a53ed2f0ce13aa1f173d1`, with `scripts_ref` at the same commit, `kind: plugin`, `check_site_assets: true` and `check_llms: true`: the organisation's repository standard, the built-site asset scan and the non-empty `llms.txt` check |
| `ci` | passes only when every job above passed |

The reusable plugin CI's `docs` job builds the site strictly and checks its faces and font hosts, so `ci.yml` keeps no
standalone `docs` job.

`ci` is the one check the branch rule requires. It carries `if: always()` and fails when any job in its `needs` did not
succeed, so a red `plugin`, `pack`, `brand` or `repo-check` job fails the required check. The workflow also runs
on `merge_group`, so a merge queue waits for the same gate, and its concurrency group cancels a superseded pull request
run but never a push to `master`.

The reusable `check` job runs Node 24 and `npm ci --ignore-scripts`, `npm run lint`, `npm run typecheck`,
`npm run bundle && git diff --exit-code dist/`, `npm test`, `npx --no-install plugin-kit check` and
`npx --no-install plugin-kit docs --check`.

## What the gate runs

```sh
npm ci --ignore-scripts
npm run lint
npm run check:brand
npm run typecheck
npm run bundle && git diff --exit-code dist/
npm test
npm run test:pack
npx plugin-kit docs --check
npx plugin-kit check
```

The same commands run locally. See [testing](testing.md) for each suite.

## The docs site

`.github/workflows/docs.yml` builds the site with `mkdocs build --strict` on `boxd-public` and deploys it with
`actions/deploy-pages`, pinned to a full commit. The deploy job runs only on a push to `master`; a manual run on another
branch builds and stops. Turning Pages on is a repository setting.

`boxd-public` intercepts TLS, and Node trusts only its bundled roots, so `actions/configure-pages`, `upload-pages-artifact`
and `deploy-pages` fail with a chain error. The workflow sets `NODE_EXTRA_CA_CERTS` to Ubuntu's own bundle,
`/etc/ssl/certs/ca-certificates.crt`, which carries the intercepting CA. Only an Ubuntu runner has that file; elsewhere
the variable names a path Node cannot read and Node ignores it.

Build the site locally with the pinned requirements:

```sh
python3 -m venv .venv && .venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

The source is `mkdocs.yml` and the pages under `docs/`.
