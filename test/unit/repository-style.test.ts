// The repository style, held in the repository itself: the README's sections, the MkDocs site with its docs job, and
// no legacy word in the prose a reader meets (principles' how-we-work/repository-style.md). The organisation's
// repository checker applies the same rules over the GitHub API; this test catches a regression before a push.
//
// Code is skipped, as the standard says: a published package or a cloud resource may keep an old name as an
// identifier, in code formatting.
import assert from "node:assert/strict"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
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
  readonly uses?: string
  readonly with?: Readonly<Record<string, unknown>>
  readonly permissions?: Readonly<Record<string, string>>
  readonly "runs-on"?: string
  readonly needs?: string | readonly string[]
  readonly if?: string
  readonly steps?: readonly {
    readonly run?: string
    readonly uses?: string
    readonly env?: Readonly<Record<string, string>>
  }[]
}

type Workflow = { readonly jobs?: Readonly<Record<string, WorkflowJob>> }

const workflow = (path: string) => parseYaml(read(path)) as Workflow

/** The reviewed commit of the organisation's .github repository that every reusable workflow is pinned to. */
const REUSABLE_COMMIT = "494b0603415be54b4028b4c33e4f64b1a3d98266"

/** The caller's `uses:` for one of the organisation's reusable workflows. */
const reusable = (name: string) => `we-the-rebel-alliance/.github/.github/workflows/${name}@${REUSABLE_COMMIT}`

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

test("the reusable plugin CI runs the code gate, the docs, actionlint and the install smoke test", () => {
  const plugin = workflow(".github/workflows/ci.yml").jobs?.plugin
  assert.ok(plugin, "ci.yml has no plugin job")
  assert.equal(plugin?.uses, reusable("reusable-plugin-ci.yml"))
  assert.equal(plugin?.with?.runner, "boxd-public")
  assert.equal(plugin?.with?.install, true)
})

test("the pack test stays a job of its own, because the reusable check does not run it", () => {
  const pack = workflow(".github/workflows/ci.yml").jobs?.pack
  assert.ok(pack, "ci.yml has no pack job")
  assert.equal(pack?.["runs-on"], "boxd-public")
  assert.ok(pack?.steps?.some((step) => step.run === "npm run test:pack"), "the pack job does not run the pack test")
})

test("the CI runs on a merge queue, and cancels only a superseded pull request run", () => {
  const config = parseYaml(read(".github/workflows/ci.yml")) as {
    readonly on?: {
      readonly pull_request?: unknown
      readonly push?: { readonly branches?: readonly string[] }
      readonly merge_group?: unknown
    }
    readonly concurrency?: { readonly group?: string; readonly "cancel-in-progress"?: unknown }
  }
  assert.ok(config.on?.pull_request !== undefined, "ci.yml does not run on pull_request")
  assert.ok(config.on?.merge_group !== undefined, "ci.yml does not run on merge_group")
  assert.deepEqual(config.on?.push?.branches, ["master"])
  assert.match(config.concurrency?.group ?? "", /^ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}$/u)
  assert.match(String(config.concurrency?.["cancel-in-progress"]), /github\.ref != 'refs\/heads\/master'/u)
})

test("the required check is named ci, and it fails when a job above it does", () => {
  const ci = workflow(".github/workflows/ci.yml").jobs?.ci
  assert.equal(ci?.name, "ci")
  const needs = [ci?.needs ?? []].flat()
  assert.ok(needs.includes("plugin"), "the ci job does not need the reusable plugin CI")
  assert.ok(needs.includes("pack"), "the ci job does not need the pack job")
  assert.match(ci?.if ?? "", /always\(\)/u, "the ci job does not run when a job above it failed")
  assert.ok(
    ci?.steps?.some((step) => step.env?.RESULTS?.includes("needs.*.result")),
    "the ci job does not read its needs' results",
  )
})

test("the Pages deploy calls the reusable docs publish workflow", () => {
  const pages = workflow(".github/workflows/docs.yml").jobs?.pages
  assert.ok(pages, "docs.yml has no pages job")
  assert.equal(pages?.uses, reusable("reusable-docs-publish.yml"))
  assert.equal(pages?.with?.runner, "boxd-public")
  assert.equal(pages?.permissions?.pages, "write")
  assert.equal(pages?.permissions?.["id-token"], "write")
})

test("the Release calls the reusable plugin release workflow with contents: write", () => {
  const release = workflow(".github/workflows/release.yml").jobs?.release
  assert.ok(release, "release.yml has no release job")
  assert.equal(release?.uses, reusable("reusable-plugin-release.yml"))
  assert.equal(release?.with?.runner, "boxd-public")
  assert.equal(release?.permissions?.contents, "write")
})
