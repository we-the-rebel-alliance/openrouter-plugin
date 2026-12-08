#!/usr/bin/env node
// The brand guard: no file in this repository names another product (principle 4.5).
//
// The three names are assembled from fragments, so this file carries none of them and passes the check it runs. Every
// tracked file and every untracked file not ignored is read as bytes, and every path is read too: a file called after a
// product names it just as plainly as a line of code. The name is banned at a word edge, where an edge is the start or
// end of the file, or a byte that is not a letter or a digit, so an ordinary English word that ends in the same letters
// still passes.
//
// plugin-contract v0.4.1 stopped exporting a default sign-in brand, so the committed bundle no longer carries one and no
// file needs an allowance. An empty map is kept so a file that must carry a name again, with a reason, can say so here
// and a new occurrence still fails rather than hides.
//
//   node scripts/check-brand.mjs              check the tree
//   node scripts/check-brand.mjs --self-test  prove the check fails on a planted name and on a changed count, then
//                                             remove the plants
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const names = [`jel${"ly"}`, `toq${"an"}`, `ru${"ne"}`]
const source = `(?<![A-Za-z0-9])(?:${names.join("|")})(?![A-Za-z0-9])`
const anyName = new RegExp(source, "gi")
const oneName = new RegExp(source, "i")

/** The one file that may carry the contract's brand, and how many times it may carry it. */
const ALLOWED = new Map()

/** Every tracked file and every file not yet added, as paths relative to the repository root. */
function files() {
  return execFileSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .split("\0")
    .filter((path) => path !== "")
}

/** The occurrences of a name on each line of a text, with the line's number. */
function lines(text) {
  const found = []
  for (const [index, line] of text.split("\n").entries()) if (oneName.test(line)) found.push(`${index + 1}: ${line.trim()}`)
  return found
}

/** Every finding in the tree: a name in a path, an occurrence a file may not carry, or a changed allowance. */
function scan() {
  const findings = []
  for (const path of files()) {
    if (oneName.test(path)) findings.push(`${path}: the path names another product`)
    let text
    try {
      text = readFileSync(join(root, path), "latin1")
    } catch {
      continue
    }
    const count = [...text.matchAll(anyName)].length
    const allowed = ALLOWED.get(path)
    if (allowed !== undefined) {
      if (count !== allowed) {
        findings.push(
          `${path}: carries the name ${count} time(s), not the ${allowed} the contract inlines; ` +
            (count === 0 ? "remove the allowance in scripts/check-brand.mjs" : "find the new occurrence"),
        )
      }
      continue
    }
    if (count === 0) continue
    for (const line of lines(text)) findings.push(`${path}:${line}`)
  }
  return findings
}

/** Runs one scan, returns its findings and prints nothing. */
function quietScan() {
  return scan()
}

/** Proves the check fails on a planted name, a name behind a NUL byte, a name in a path and a changed allowance. */
function selfTest() {
  const clean = quietScan()
  if (clean.length > 0) {
    console.error("check-brand: --self-test needs a clean tree; this tree already fails:")
    for (const finding of clean) console.error(finding)
    process.exitCode = 1
    return
  }

  const plant = mkdtempSync(join(root, ".brand-self-test-"))
  const plantRelative = relative(root, plant)
  try {
    const expectFinding = (what, setup, path) => {
      setup()
      const found = quietScan()
      if (!found.some((finding) => finding.startsWith(path))) {
        throw new Error(`the ${what} did not fail the check`)
      }
    }

    const nameFile = join(plant, "name.txt")
    expectFinding(
      "planted name",
      () => writeFileSync(nameFile, `a name that must fail: ${names[0]}\n`),
      `${plantRelative}/name.txt`,
    )

    const nulFile = join(plant, "nul.txt")
    expectFinding(
      "name behind a NUL byte",
      () => writeFileSync(nulFile, `a name behind a byte: ${names[2]}\0 hidden\n`),
      `${plantRelative}/nul.txt`,
    )

    const pathPlant = join(plant, names[1])
    expectFinding(
      "name in a path",
      () => {
        rmSync(nameFile, { force: true })
        rmSync(nulFile, { force: true })
        mkdirSync(pathPlant, { recursive: true })
        writeFileSync(join(pathPlant, "notes.md"), "nothing here names a product\n")
      },
      `${plantRelative}/${names[1]}/notes.md`,
    )

    rmSync(pathPlant, { recursive: true, force: true })
    writeFileSync(join(plant, "ordinary.txt"), "prune the stale frames, pruned and pruning\n")
    const ordinary = quietScan()
    if (ordinary.length > 0) {
      throw new Error(`an ordinary word ending in the same letters failed the check: ${ordinary.join("; ")}`)
    }

    // With no allowance, the self-test plants one and changes it, so the count check is proved either way.
    const allowed = "dist/index.js"
    ALLOWED.set(allowed, 1)
    const changed = quietScan()
    ALLOWED.delete(allowed)
    if (!changed.some((finding) => finding.startsWith(allowed))) {
      throw new Error("a changed allowance did not fail the check")
    }
  } catch (error) {
    console.error(`check-brand: --self-test failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
    return
  } finally {
    rmSync(plant, { recursive: true, force: true })
  }

  console.log("check-brand: --self-test failed on the planted name, the NUL byte, the path and the changed allowance, and passed the ordinary word, as it must")
}

if (process.argv.includes("--help")) {
  console.log("node scripts/check-brand.mjs [--self-test]")
  process.exit(0)
}

if (process.argv.includes("--self-test")) {
  selfTest()
  process.exit()
}

const findings = scan()
if (findings.length > 0) {
  console.error("check-brand: the file(s) below name another product.")
  for (const finding of findings) console.error(finding)
  process.exitCode = 1
} else {
  console.log(`check-brand: ok: ${files().length} files name no other product`)
}
