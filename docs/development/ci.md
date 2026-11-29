# CI

The workflow `.github/workflows/ci.yml` runs two jobs, and the required check is named exactly `ci`.

| Job | Runs |
|---|---|
| `docs` | `python3 -m venv .venv`, installs `docs/requirements.txt`, then runs `mkdocs build --strict` |
| `ci` | the whole code gate: lint, typecheck, the bundle and its freshness, the tests, the pack check, the generated docs check and `plugin-kit check` |

Both jobs run on `boxd-public`. The `ci` job needs `docs`, runs even when `docs` failed and reads its result, so a site
that does not build turns the required check red rather than leaving it skipped.

## What the gate runs

```sh
npm ci --ignore-scripts
npm run bundle && git diff --exit-code dist/
npm run lint
npm run typecheck
npm run bundle
npm test
npm run test:pack
npx plugin-kit docs --check
npx plugin-kit check
```

The same commands run locally. See [testing](testing.md) for each suite.

## The docs site

`.github/workflows/docs.yml` builds and publishes the site to GitHub Pages on a push to `master`. Its deploy job carries
`if: github.event_name == 'push' && github.ref == 'refs/heads/master'`, so a pull request or a manual run from another
branch builds and stops.

Build the site locally with the pinned requirements:

```sh
python3 -m venv .venv && .venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

The source is `mkdocs.yml` and the pages under `docs/`.
