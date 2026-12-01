/**
 * The lockfile resolves cross-spawn past GHSA-ghv9-86vm-4v8m: 7.1.0 or later, and package.json holds it there.
 *
 * cross-spawn 7.0.0 to 7.0.6 carries the advisory (CVE-2026-137199, command injection on Windows when spawning batch
 * files). `@opencode/util` pins 7.0.6 exactly and no 2.4.x release carries 7.1, so the override moves the resolution.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..")

/** One package the lockfile records, as much of it as this test reads. */
interface LockedPackage {
  readonly version?: string
}

/** The parts of a lockfile this test reads. */
interface Lockfile {
  readonly packages?: Readonly<Record<string, LockedPackage>>
}

/** The parts of the manifest this test reads. */
interface Package {
  readonly overrides?: Readonly<Record<string, string>>
}

/** A version as three numbers, so a floor compares without a dependency of its own. */
function version(text: string): readonly [number, number, number] {
  const [major = 0, minor = 0, patch = 0] = text.split(".").map((part) => Number.parseInt(part, 10))
  return [major, minor, patch]
}

/** Whether `candidate` is at or above `floor`. */
function atLeast(candidate: string, floor: string): boolean {
  const left = version(candidate)
  const right = version(floor)
  for (const at of [0, 1, 2] as const) {
    if (left[at] !== right[at]) return left[at] > right[at]
  }
  return true
}

/** Every lockfile entry whose package is `name`, with the path npm keyed it by. */
function entries(lockfile: Lockfile, name: string): { readonly path: string; readonly version: string }[] {
  return Object.entries(lockfile.packages ?? {}).flatMap(([path, entry]) => {
    const settled = path.split("node_modules/").pop() ?? ""
    return settled === name && entry.version !== undefined ? [{ path, version: entry.version }] : []
  })
}

test("every cross-spawn the lockfile resolves is 7.1.2 or later", () => {
  const found = entries(JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")) as Lockfile, "cross-spawn")
  assert.ok(found.length > 0, "the lockfile resolves cross-spawn")
  for (const entry of found) {
    assert.ok(
      atLeast(entry.version, "7.1.2"),
      `${entry.path} resolves ${entry.version}, inside or before GHSA-ghv9-86vm-4v8m; package.json overrides it to ^7.1.2`,
    )
  }
})

test("package.json overrides cross-spawn to ^7.1.2, because a dependency pins 7.0.6 exactly", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Package
  assert.equal(pkg.overrides?.["cross-spawn"], "^7.1.2")
})
