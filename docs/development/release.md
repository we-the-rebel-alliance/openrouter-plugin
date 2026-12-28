# Release

An annotated tag `v<version>` on a green commit of `master` starts `release.yml`. `v0.0.0-beta.5` is a beta release for
OpenCode 2.6.7.

## Prepare

A release is prepared in one pull request, `chore(release): prepare vX.Y.Z`:

- the version in `package.json` and `package-lock.json`;
- the `CHANGELOG.md` section for the release;
- `npx plugin-kit docs` when the manifest changed.

Merge it only when the pull request's checks are green.

## Tag and publish

The owner pushes the tag after `master`'s CI passed:

```sh
git tag -a v0.0.0-beta.5 -m "v0.0.0-beta.5"
git push origin v0.0.0-beta.5
```

The Release workflow calls `reusable-plugin-release.yml` from `we-the-rebel-alliance/.github`, pinned to the reviewed
commit. It checks that the tag is on `master` and names the package's version, packs the release files and creates the
GitHub Release. The release carries:

- the npm tarball;
- `conformance.json`, from `plugin-kit check --json`;
- `SHA256SUMS`, for the tarball and the conformance report, each named by its bare file name, so
  `sha256sum -c SHA256SUMS` passes in the folder a person downloads.

Nothing is published to npm. A consumer pins the tag,
`github:we-the-rebel-alliance/openrouter-plugin#v0.0.0-beta.5`, and the committed `dist/index.js` is what the tag installs.
