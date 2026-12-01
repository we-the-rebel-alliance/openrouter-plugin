// The repository style, held in the repository itself: the README's sections, the MkDocs site with its docs job, and
// no legacy word in the prose a reader meets (principles' how-we-work/repository-style.md). The organisation's
// repository checker applies the same rules over the GitHub API; this test catches a regression before a push.
//
// Code is skipped, as the standard says: a published package or a cloud resource may keep an old name as an
// identifier, in code formatting.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")

/** The README's sections, in the standard's order. */
const SECTIONS = ["What it does", "Contract", "Highlights", "30-second start", "Documentation", "Development", "Release", "Licence"] as const

/** The five lines the README's contract holds, and the docs page repeats in full. */
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"] as const

/** The standard's legacy words, and what each one is. */
const LEGACY: readonly (readonly [RegExp, string])[] = [
  [/(?<![@\w-])joe-broadhead\/(?:opencode-[a-z0-9-]+|messaging|heyjelly-deploy|[a-z0-9-]+-plugin)\b/u, "an old repository path"],
  [/(?<![\w/@])opencode-mem(?:ory)?\b/u, "opencode-mem"],
  [/@joe-broadhead\/[a-z0-9-]+/u, "a package name outside code"],
  [/\bhey[- ]?jelly\b/iu, "HeyJelly"],
  [/\bJelly\b/u, "Jelly, capitalised"],
  [/\bParley\b/u, "Parley"],
  [/\bMneme\b/u, "Mneme"],
  [/\btoqan artifacts\b/iu, "toqan artifacts"],
  [/\b(?:split from|formerly|moved from|renamed from)\b/iu, "history"],
]

/** The README states what is true today: no decision or issue number and no plan. */
const HISTORY: readonly (readonly [RegExp, string])[] = [
  [/\bD\d{3,4}\b/u, "a decision number"],
  [/(?<![\w&])#\d+\b/u, "an issue or pull request number"],
]

/** The files the style holds, besides the README and the docs. */
const METADATA = ["mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "package.json"] as const

/** The text a reader meets: fenced code, HTML comments and inline code removed. */
function prose(text: string): string {
  return text
    .replace(/(```|~~~).*?\1/gsu, "")
    .replace(/<!--.*?-->/gsu, "")
    .replace(/`[^`\n]*`/gu, "")
}

/** Every Markdown file under a folder, at any depth. */
function markdownFiles(folder: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, folder))) {
    const path = `${folder}/${entry}`
    if (statSync(join(root, path)).isDirectory()) found.push(...markdownFiles(path))
    else if (entry.endsWith(".md")) found.push(path)
  }
  return found
}

/** The pages the style's legacy-word rule covers; a decision record keeps its words. */
function docsPages(): string[] {
  return markdownFiles("docs").filter((path) => !/^docs\/(?:decisions|adr|adrs)\//u.test(path))
}

type WorkflowJob = {
  readonly name?: string
  readonly "runs-on"?: string
  readonly needs?: string | readonly string[]
  readonly if?: string
  readonly steps?: readonly { readonly run?: string; readonly uses?: string }[]
}

type Workflow = { readonly jobs?: Readonly<Record<string, WorkflowJob>> }

const workflow = (path: string) => parseYaml(read(path)) as Workflow

/** The `run` scripts of a workflow's steps, in order across its jobs. */
function stepScripts(path: string): string[] {
  return Object.values(workflow(path).jobs ?? {}).flatMap((job) =>
    (job.steps ?? []).map((step) => (typeof step.run === "string" ? step.run : "")),
  )
}

/** The first step script and trimmed line that match the pattern, with the script's place in the workflow. */
function findLine(path: string, pattern: RegExp): { readonly at: number; readonly line: string } | undefined {
  const scripts = stepScripts(path)
  for (const [at, script] of scripts.entries()) {
    for (const line of script.split("\n")) {
      if (pattern.test(line.trim())) return { at, line: line.trim() }
    }
  }
  return undefined
}

test("the README is titled with the product's name, not a package", () => {
  const title = /^#\s+(.+)$/mu.exec(prose(read("README.md")))?.[1]?.trim()
  assert.equal(title, "OpenRouter plugin")
})

test("the README has the standard's sections, in the standard's order", () => {
  const heads = [...prose(read("README.md")).matchAll(/^##\s+(.+)$/gmu)].map((match) => match[1]?.trim().toLowerCase() ?? "")
  const positions = SECTIONS.map((section) => {
    const at = heads.findIndex((head) => head.startsWith(section.toLowerCase()))
    assert.ok(at >= 0, `the README has no \`## ${section}\` section`)
    return at
  })
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), "the README's sections are in the standard's order")
})

test("the README's contract has its five lines, each saying something", () => {
  const contract = /^##\s+Contract\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/mu.exec(prose(read("README.md")))?.[1] ?? ""
  for (const label of CONTRACT) {
    const line = new RegExp(`^\\s*[-*]\\s+\\*\\*${label}:\\*\\*(.*)$`, "mu").exec(contract)
    assert.ok(line, `the contract has no \`**${label}:**\` line`)
    assert.ok(line[1]?.trim(), `the contract's \`**${label}:**\` line says nothing`)
  }
})

test("the docs site states the contract in full, under Reference", () => {
  const page = read("docs/reference/contract.md")
  for (const label of CONTRACT) assert.match(page, new RegExp(`^## ${label}$`, "mu"), `the contract page has no ${label} section`)
  const config = read("mkdocs.yml")
  const reference = config.slice(config.indexOf("\n  - Reference:"), config.indexOf("\n  - Development:"))
  assert.match(reference, /- Contract: reference\/contract\.md/u, "the contract page is not under Reference")
})

test("the README says nothing that happened", () => {
  const text = prose(read("README.md"))
  for (const [pattern, what] of HISTORY) assert.doesNotMatch(text, pattern, `the README names ${what}`)
})

test("every install line pins the tag of the package's own version", () => {
  // The README and the docs install the plugin from a tag of the release being prepared, so a version bump that misses
  // one of them would publish an install line pointing at an older release. Read the package's version here, not the
  // manifest's, so the style holds without the plugin's own sources.
  const { version } = JSON.parse(read("package.json")) as { readonly version: string }
  const pins = ["README.md", ...docsPages()].flatMap((path) =>
    [...read(path).matchAll(/openrouter-plugin#v(\d+\.\d+\.\d+)/gu)].map((match) => ({ path, pin: match[1] ?? "" })),
  )
  assert.ok(pins.length > 0, "no page pins the released tag a consumer installs")
  for (const { path, pin } of pins) assert.equal(pin, version, `${path} pins v${pin}, but the package is ${version}`)
})

test("every relative link in the README and the docs resolves", () => {
  const broken: string[] = []
  for (const page of ["README.md", ...docsPages()]) {
    const text = prose(read(page))
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/gu)) {
      const target = match[1] ?? ""
      if (/^[a-z][a-z0-9+.-]*:/iu.test(target) || target.startsWith("#")) continue
      const path = (target.split("#")[0] ?? "").split("?")[0] ?? ""
      if (path !== "" && !existsSync(resolve(root, dirname(page), path))) broken.push(`${page}: ${target}`)
    }
  }
  assert.deepEqual(broken, [])
})

test("no legacy word appears in the README, the metadata or the docs", () => {
  const paths = ["README.md", ...METADATA.filter((path) => existsSync(join(root, path))), ...docsPages()]
  const found: string[] = []
  for (const path of paths) {
    const lines = prose(read(path)).split("\n")
    for (const [pattern, what] of LEGACY) {
      const at = lines.findIndex((line) => pattern.test(line))
      if (at >= 0) found.push(`${path}:${at + 1}: ${what}`)
    }
  }
  assert.deepEqual(found, [])
})

test("the site is MkDocs on the Material theme, with the four sections in its nav", () => {
  const config = read("mkdocs.yml")
  assert.match(config, /name: material/u)
  assert.match(config, /site_url: https:\/\/we-the-rebel-alliance\.github\.io\/openrouter-plugin\//u)
  for (const section of ["Getting started", "Guides", "Reference", "Development"]) {
    assert.match(config, new RegExp(`\\n  - ${section}:`, "u"), `mkdocs.yml has no ${section} section`)
  }
  assert.ok(read("docs/index.md").length > 0)
})

test("the nav holds every docs page and names no page that is absent", () => {
  const config = read("mkdocs.yml")
  const nav = config.slice(config.indexOf("\nnav:\n"))
  const named = [...nav.matchAll(/:\s*([\w./-]+\.md)\s*$/gmu)].map((match) => match[1] ?? "")
  assert.ok(named.length > 0)
  for (const path of named) assert.ok(existsSync(join(root, "docs", path)), `mkdocs.yml's nav names docs/${path}, which is absent`)
  for (const path of docsPages()) {
    const relative = path.slice("docs/".length)
    assert.ok(config.includes(`: ${relative}`), `mkdocs.yml's nav does not list ${relative}`)
  }
})

test("every documentation requirement is pinned", () => {
  const requirements = read("docs/requirements.txt")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
  assert.ok(requirements.length > 0)
  assert.deepEqual(
    requirements.filter((line) => !line.includes("==")),
    [],
  )
})

test("the errors reference carries the generated table the README carries", () => {
  const generated = (text: string) => {
    const start = text.indexOf("<!-- generated:errors -->")
    const end = text.indexOf("<!-- /generated:errors -->", start)
    return text.slice(start, end + "<!-- /generated:errors -->".length)
  }
  assert.equal(generated(read("docs/reference/errors.md")), generated(read("README.md")))
})

test("the docs job builds the site with --strict on the public runner", () => {
  const docs = workflow(".github/workflows/ci.yml").jobs?.docs
  assert.ok(docs, "ci.yml has no docs job")
  assert.equal(docs?.["runs-on"], "boxd-public")
  assert.ok(docs?.steps?.some((step) => step.run?.includes("mkdocs build --strict")))
})

test("the required check is named ci, and it fails when the docs job does", () => {
  const ci = workflow(".github/workflows/ci.yml").jobs?.ci
  assert.equal(ci?.name, "ci")
  assert.ok([ci?.needs ?? []].flat().includes("docs"), "the ci job does not need the docs job")
  assert.match(ci?.if ?? "", /!cancelled\(\)/u, "the ci job does not run when the docs job failed")
  assert.ok(
    ci?.steps?.some((step) => step.run?.includes("needs.docs.result")),
    "the ci job does not read the docs job's result",
  )
})

test("the Pages deploy is held to a push to master", () => {
  const deploy = workflow(".github/workflows/docs.yml").jobs?.deploy
  assert.ok(deploy, "docs.yml has no deploy job")
  assert.equal(deploy?.["runs-on"], "boxd-public")
  assert.equal(deploy?.if, "github.event_name == 'push' && github.ref == 'refs/heads/master'")
  assert.ok(deploy?.steps?.some((step) => step.uses?.startsWith("actions/deploy-pages@")))
})

test("the Release's SHA256SUMS names bare files, so sha256sum -c passes on a download", () => {
  const write = findLine(".github/workflows/release.yml", /sha256sum\b.*> .*SHA256SUMS\)?$/)
  assert.ok(write !== undefined, "release.yml writes no SHA256SUMS")
  assert.equal(
    write.line,
    "(cd release && sha256sum ./*.tgz ./conformance.json > SHA256SUMS)",
    "release.yml writes SHA256SUMS with a folder in each name",
  )
  const check = findLine(".github/workflows/release.yml", /sha256sum -c SHA256SUMS\)?$/)
  assert.ok(check !== undefined, "release.yml does not check SHA256SUMS")
  assert.equal(check.line, "(cd release && sha256sum -c SHA256SUMS)", "release.yml checks SHA256SUMS somewhere else")
  assert.ok(check.at > write.at, "release.yml checks SHA256SUMS before it writes them")

  const directory = mkdtempSync(join(tmpdir(), "release-sums-"))
  const download = mkdtempSync(join(tmpdir(), "release-download-"))
  try {
    mkdirSync(join(directory, "release"))
    writeFileSync(join(directory, "release", "example-0.0.0.tgz"), "the tarball")
    writeFileSync(join(directory, "release", "conformance.json"), "{}\n")
    execFileSync("bash", ["-c", `set -euo pipefail\n${write.line}\n${check.line}`], { cwd: directory, stdio: "pipe" })
    const sums = readFileSync(join(directory, "release", "SHA256SUMS"), "utf8").trim().split("\n")
    assert.equal(sums.length, 2, "SHA256SUMS does not name both release files")
    for (const line of sums) {
      const name = line.split(/\s+/).slice(1).join(" ")
      assert.match(name, /^\.\/[^/]+$/, `SHA256SUMS names ${name}, not a file beside it`)
    }
    for (const file of ["example-0.0.0.tgz", "conformance.json", "SHA256SUMS"]) {
      copyFileSync(join(directory, "release", file), join(download, file))
    }
    execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: download, stdio: "pipe" })
  } finally {
    rmSync(directory, { recursive: true, force: true })
    rmSync(download, { recursive: true, force: true })
  }
})
