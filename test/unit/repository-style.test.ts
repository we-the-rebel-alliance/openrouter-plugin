// The repository style, held in the repository itself: the README's sections, the MkDocs site with its docs job, and
// no legacy word in the prose a reader meets (principles' how-we-work/repository-style.md). The organisation's
// repository checker applies the same rules over the GitHub API; this test catches a regression before a push.
//
// Code is skipped, as the standard says: a published package or a cloud resource may keep an old name as an
// identifier, in code formatting.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")

/** The README's sections, in the standard's order. */
const SECTIONS = ["What it does", "Contract", "Highlights", "30-second start", "Documentation", "Capabilities", "Errors", "Development", "Release", "Licence"] as const

/** The five lines the README's contract holds, and the docs page repeats in full. */
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"] as const

/**
 * The standard's legacy words, and what each one is. The three product names are held by `scripts/check-brand.mjs`,
 * which reads every file and fails on one; this list is the prose the style still refuses.
 */
const LEGACY: readonly (readonly [RegExp, string])[] = [
  [/(?<![@\w-])joe-broadhead\/(?:opencode-[a-z0-9-]+|messaging|[a-z0-9-]+-plugin)\b/u, "an old repository path"],
  [/(?<![\w/@])opencode-mem(?:ory)?\b/u, "opencode-mem"],
  [/@joe-broadhead\/[a-z0-9-]+/u, "a package name outside code"],
  [/\bParley\b/u, "Parley"],
  [/\bMneme\b/u, "Mneme"],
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

/** Every TypeScript source under a folder, at any depth. */
function sourceFiles(folder: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, folder))) {
    const path = `${folder}/${entry}`
    if (statSync(join(root, path)).isDirectory()) found.push(...sourceFiles(path))
    else if (entry.endsWith(".ts")) found.push(path)
  }
  return found
}

/** The pages the style's legacy-word rule covers; a decision record and a font's attribution are not pages. */
function docsPages(): string[] {
  return markdownFiles("docs").filter((path) => !/^docs\/(?:decisions|adr|adrs|fonts)\//u.test(path))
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

type Workflow = { readonly jobs?: Readonly<Record<string, WorkflowJob>>; readonly env?: Readonly<Record<string, string>> }

const workflow = (path: string) => parseYaml(read(path)) as Workflow

/** The reviewed commit of the organisation's .github repository that the release workflow is pinned to. */
const RELEASE_COMMIT = "676c58ee37ae4d3661ffca68150f37bfe84adabc"

/** The caller's `uses:` for one of the organisation's reusable workflows, at `master` unless it is the release. */
const reusable = (name: string) =>
  `we-the-rebel-alliance/.github/.github/workflows/${name}@${name === "reusable-plugin-release.yml" ? RELEASE_COMMIT : "master"}`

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
  // A link target is not prose: the managed header links `#30-second-start`, which is an anchor, not issue 30.
  const text = prose(read("README.md")).replace(/\]\([^)\s]+\)/gu, "]")
  for (const [pattern, what] of HISTORY) assert.doesNotMatch(text, pattern, `the README names ${what}`)
})

test("every install line pins the beta tag of the package's own version", () => {
  // The README and the docs install the plugin from the tag of the release being prepared, so a version bump that
  // misses one of them would publish an install line pointing at an older release. Read the package's version here,
  // not the manifest's, so the style holds without the plugin's own sources.
  const { version } = JSON.parse(read("package.json")) as { readonly version: string }
  const tag = `v${version}`
  const pins = ["README.md", ...docsPages()].flatMap((path) =>
    [...read(path).matchAll(/openrouter-plugin#((?:beta-)?v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/gu)].map((match) => ({
      path,
      pin: match[1] ?? "",
    })),
  )
  assert.ok(pins.length > 0, "no page pins the release tag a consumer installs")
  for (const { path, pin } of pins) assert.equal(pin, tag, `${path} pins ${pin}, but the package is ${version}`)
})

test("the package names its release, its host range and its contract pin", () => {
  const pkg = JSON.parse(read("package.json")) as {
    readonly version: string
    readonly capabilities: { readonly plugin: { readonly host: { readonly opencode: string; readonly tested: readonly string[] } } }
    readonly devDependencies: Readonly<Record<string, string>>
  }
  assert.equal(pkg.version, "0.0.12", "the package version")
  assert.deepEqual(pkg.capabilities.plugin.host, { opencode: "2.6.7", tested: [] }, "the host range")
  const contract = "git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.8.3"
  assert.equal(pkg.devDependencies["@we-the-rebel-alliance/plugin-contract"], contract, "the contract pin")
  for (const name of ["@opencode/plugin", "@opencode/sdk"]) assert.equal(pkg.devDependencies[name], "2.6.7", name)

  const lock = JSON.parse(read("package-lock.json")) as {
    readonly packages: Record<string, { readonly version?: string; readonly resolved?: string }>
  }
  const pinned = lock.packages["node_modules/@we-the-rebel-alliance/plugin-contract"]
  assert.equal(pinned?.version, "0.8.3", "the lockfile contract version")
  assert.equal(
    pinned?.resolved,
    "git+https://github.com/we-the-rebel-alliance/plugin-contract.git#cccf84a31421717b335bde9f7d06bf86e5a863ec",
    "the lockfile contract commit",
  )
  assert.doesNotMatch(read("package-lock.json"), /git\+ssh:/u, "the lockfile resolves a dependency over ssh")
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

/** The faces the site sets text in, each with the weight and style its `@font-face` declares. */
const FACES = [
  ["openmono", "OpenMono-Regular.woff2", "400", "normal"],
  ["openmono", "OpenMono-Italic.woff2", "400", "italic"],
  ["openmono", "OpenMono-SemiBold.woff2", "600", "normal"],
  ["openmono", "OpenMono-Bold.woff2", "700", "normal"],
  ["inter", "InterVariable.woff2", "100 900", "normal"],
  ["inter", "InterVariable-Italic.woff2", "100 900", "italic"],
] as const

test("the site sets code in OpenMono and text in Inter, self-hosted and pinned by their sums", () => {
  const css = read("docs/stylesheets/extra.css")
  assert.match(css, /--md-code-font: "OpenMono"/u)
  assert.match(css, /--md-text-font: "Inter"/u)
  for (const [family, face, weight, style] of FACES) {
    const path = `docs/fonts/${family}/${face}`
    assert.ok(existsSync(join(root, path)), `${path} is absent`)
    assert.match(
      css,
      new RegExp(`font-family: "${family === "openmono" ? "OpenMono" : "Inter"}";[^}]*font-style: ${style};[^}]*font-weight: ${weight};[^}]*url\\("\\.\\./fonts/${family}/${face}"\\)`, "u"),
      `extra.css has no @font-face for ${path}`,
    )
    const digest = createHash("sha256").update(readFileSync(join(root, path))).digest("hex")
    const attribution = read(`docs/fonts/${family}/ATTRIBUTION.md`)
    assert.match(attribution, new RegExp(`\\|\\s*\`${face}\`\\s*\\|[^|]*\\|[^|]*\\|\\s*\`${digest}\`\\s*\\|`, "u"), `${face} is not pinned to its bytes`)
    assert.ok(existsSync(join(root, `docs/fonts/${family}/OFL.txt`)), `docs/fonts/${family}/OFL.txt is absent`)
    assert.match(attribution, /anomalyco\/openmono|rsms\/inter/u, `${family}'s attribution names no release`)
  }
  assert.match(read("mkdocs.yml"), /^\s{2}font: false$/mu)
})

test("no page, stylesheet or theme asks another host for a font", () => {
  const FONT_HOST = /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|fonts\.bunny\.net|fontsource/u
  const paths = ["mkdocs.yml", "package.json", "docs/stylesheets/extra.css", ...docsPages()]
  for (const path of paths) assert.doesNotMatch(read(path), FONT_HOST, `${path} names a font host`)
  assert.doesNotMatch(read("package.json"), /@fontsource|typeface-|fontsource-/u, "package.json names a font package")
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

test("the reusable plugin CI runs the code gate, the docs, actionlint and the 2.6.7 install smoke test", () => {
  const plugin = workflow(".github/workflows/ci.yml").jobs?.plugin
  assert.ok(plugin, "ci.yml has no plugin job")
  assert.equal(plugin?.uses, reusable("reusable-plugin-ci.yml"))
  assert.equal(plugin?.with?.runner, "boxd-public")
  assert.equal(plugin?.with?.install, true)
  assert.equal(plugin?.with?.["opencode-version"], "2.6.7")
})

test("the repository check runs the organisation's standard for a plugin", () => {
  const repoCheck = workflow(".github/workflows/ci.yml").jobs?.["repo-check"]
  assert.ok(repoCheck, "ci.yml has no repo-check job")
  assert.equal(repoCheck?.uses, reusable("reusable-repository-check.yml"))
  assert.equal(repoCheck?.with?.runner, "boxd-public")
  assert.equal(repoCheck?.with?.kind, "plugin")
})

test("the pack test stays a job of its own, because the reusable check does not run it", () => {
  const pack = workflow(".github/workflows/ci.yml").jobs?.pack
  assert.ok(pack, "ci.yml has no pack job")
  assert.equal(pack?.["runs-on"], "boxd-public")
  assert.ok(pack?.steps?.some((step) => step.run === "npm run test:pack"), "the pack job does not run the pack test")
})

test("the docs job builds the site and proves it carries its faces and asks no font host", () => {
  const docs = workflow(".github/workflows/ci.yml").jobs?.docs
  assert.ok(docs, "ci.yml has no docs job")
  assert.equal(docs?.["runs-on"], "boxd-public")
  assert.ok(docs?.steps?.some((step) => step.run?.includes("mkdocs build --strict")), "the docs job does not build the site")
  assert.ok(docs?.steps?.some((step) => step.run?.includes("--md-code-font")), "the docs job does not check the faces")
})

test("the brand job runs the guard and its self-test", () => {
  const brand = workflow(".github/workflows/ci.yml").jobs?.brand
  assert.ok(brand, "ci.yml has no brand job")
  assert.equal(brand?.["runs-on"], "boxd-public")
  assert.ok(brand?.steps?.some((step) => step.run === "node scripts/check-brand.mjs --self-test"), "the brand job does not prove the guard fails")
  assert.ok(brand?.steps?.some((step) => step.run === "node scripts/check-brand.mjs"), "the brand job does not run the guard")
})

test("the brand guard reads every file and holds no allowance for a product name", () => {
  assert.equal(existsSync(join(root, ".plugin-kit/forbidden-allow")), false, "the kit's forbidden allow file still carries an exception")
  const guard = read("scripts/check-brand.mjs")
  assert.match(guard, /ls-files/u, "the guard does not read the repository's files")
  assert.match(guard, /--self-test/u, "the guard has no self-test")
})

test("the package is private and nothing publishes to npm", () => {
  const pkg = JSON.parse(read("package.json")) as { readonly private?: boolean; readonly publishConfig?: unknown }
  assert.equal(pkg.private, true)
  assert.equal(pkg.publishConfig, undefined)
  for (const path of [".github/workflows/ci.yml", ".github/workflows/docs.yml", ".github/workflows/release.yml", "package.json"]) {
    assert.doesNotMatch(read(path), /\bnpm publish\b|\bNPM_TOKEN\b/u, `${path} publishes to npm`)
  }
  assert.equal(existsSync(join(root, ".npmrc")), false, "the repository carries an npm credential file")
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
  assert.ok(needs.includes("docs"), "the ci job does not need the docs job")
  assert.ok(needs.includes("brand"), "the ci job does not need the brand job")
  assert.ok(needs.includes("repo-check"), "the ci job does not need the repository check")
  assert.match(ci?.if ?? "", /always\(\)/u, "the ci job does not run when a job above it failed")
  assert.ok(
    ci?.steps?.some((step) => step.env?.RESULTS?.includes("needs.*.result")),
    "the ci job does not read its needs' results",
  )
})

test("the Pages deploy builds on the public runner and deploys only from master", () => {
  const jobs = workflow(".github/workflows/docs.yml").jobs
  const build = jobs?.build
  const deploy = jobs?.deploy
  assert.ok(build, "docs.yml has no build job")
  assert.ok(deploy, "docs.yml has no deploy job")
  assert.equal(build?.["runs-on"], "boxd-public")
  assert.ok(build?.steps?.some((step) => step.run?.includes("mkdocs build --strict")), "the build job does not build the site")
  assert.ok(
    build?.steps?.some((step) => step.uses === "actions/configure-pages@45bfe0192ca1faeb007ade9deae92b16b8254a0d"),
    "the build job does not configure Pages",
  )
  assert.ok(
    build?.steps?.some((step) => step.uses === "actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9"),
    "the build job does not upload the Pages artefact",
  )
  assert.equal(deploy?.["runs-on"], "boxd-public")
  assert.match(deploy?.if ?? "", /github\.event_name == 'push'.*github\.ref == 'refs\/heads\/master'/u)
  assert.equal(deploy?.permissions?.pages, "write")
  assert.equal(deploy?.permissions?.["id-token"], "write")
  assert.ok(
    deploy?.steps?.some((step) => step.uses === "actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346"),
    "the deploy job does not deploy the Pages artefact",
  )
})

test("the Release calls the reusable plugin release workflow with contents: write", () => {
  const release = workflow(".github/workflows/release.yml").jobs?.release
  assert.ok(release, "release.yml has no release job")
  assert.equal(release?.uses, reusable("reusable-plugin-release.yml"))
  assert.equal(release?.with?.runner, "boxd-public")
  assert.equal(release?.permissions?.contents, "write")
})

test("the Pages workflow trusts the runner's intercepting CA, so configure-pages reaches GitHub", () => {
  // `boxd-public` intercepts TLS, and Node trusts only its bundled roots. Without the system bundle,
  // actions/configure-pages and actions/deploy-pages fail with a chain error on every run.
  const config = workflow(".github/workflows/docs.yml")
  assert.equal(
    config.env?.NODE_EXTRA_CA_CERTS,
    "/etc/ssl/certs/ca-certificates.crt",
    "docs.yml does not set NODE_EXTRA_CA_CERTS for the Pages jobs",
  )
})

test("no page names an OpenCode release but the exact supported beta host", () => {
  // `package.json` names the exact supported host. A page that restates an older one sends a reader to the wrong host,
  // so the prose reads the version from `package.json` and never states its own. Empty `tested` still names the exact
  // supported host for the beta rule.
  const pkg = JSON.parse(read("package.json")) as {
    readonly capabilities: { readonly plugin: { readonly host: { readonly opencode: string; readonly tested: readonly string[] } } }
  }
  const range = pkg.capabilities.plugin.host.opencode
  const tested = pkg.capabilities.plugin.host.tested
  assert.equal(range, "2.6.7", "the exact beta host")
  assert.deepEqual(tested, [], "tested stays empty until a stock binary runs")
  const allowed = new Set([range, ...tested])
  const claim = /(?:OpenCode|@opencode\/(?:plugin|sdk))[^.\n]{0,48}?(\d+\.\d+\.\d+)/gu
  const stale: string[] = []
  for (const path of ["README.md", ...METADATA.filter((file) => existsSync(join(root, file))), ...docsPages()]) {
    // A complex range is set aside as a range; an exact supported host remains a claim checked against the host.
    const text = /^\d+\.\d+\.\d+$/u.test(range) ? read(path) : read(path).replaceAll(range, " ")
    for (const match of text.matchAll(claim)) {
      const version = match[1] ?? ""
      if (!allowed.has(version)) stale.push(`${path}: names OpenCode ${version}`)
    }
  }
  assert.deepEqual(stale, [], `the supported host is ${range}`)
})

test("no page restates a contract release the package does not pin", () => {
  // The pin is `package.json`'s `#v<version>`. A page that quotes another release is a stale copy of the pin.
  const pin = /plugin-contract\.git#v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/u.exec(
    JSON.parse(read("package.json")).devDependencies["@we-the-rebel-alliance/plugin-contract"],
  )?.[1]
  assert.ok(pin !== undefined, "package.json pins no contract release tag")
  const quoted = /plugin-contract\.git#v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/gu
  const stale: string[] = []
  for (const path of ["README.md", ...METADATA.filter((file) => existsSync(join(root, file))), ...docsPages()]) {
    for (const match of read(path).matchAll(quoted)) {
      if (match[1] !== pin) stale.push(`${path}: quotes contract v${match[1]}`)
    }
  }
  assert.deepEqual(stale, [], `the pinned contract release is v${pin}`)
})

test("the site loads no script or style from another host, and declares no fence no page uses", () => {
  // A self-hosted site asks no other host for a font, a script or a style. A custom fence no page uses is dead
  // configuration that also pulls its renderer from a CDN into every page.
  const config = parseYaml(read("mkdocs.yml")) as {
    readonly extra_css?: readonly string[]
    readonly extra_javascript?: readonly string[]
    readonly markdown_extensions?: readonly (string | Record<string, { readonly custom_fences?: readonly { readonly name?: string }[] }>)[]
  }
  const assets = [...(config.extra_css ?? []), ...(config.extra_javascript ?? [])]
  assert.ok(assets.length > 0, "the site loads no asset of its own")
  for (const asset of assets) {
    assert.doesNotMatch(asset, /^[a-z][a-z0-9+.-]*:/iu, `${asset} comes from another host`)
    assert.ok(existsSync(join(root, "docs", asset)), `mkdocs.yml loads docs/${asset}, which is absent`)
  }

  const fences = (config.markdown_extensions ?? []).flatMap((extension) =>
    typeof extension === "string" ? [] : (Object.values(extension)[0]?.custom_fences ?? []).map((fence) => fence.name ?? ""),
  )
  const pages = docsPages().map(read).join("\n")
  for (const name of fences) {
    assert.match(pages, new RegExp(`^(?:\`\`\`|~~~)${name}\\s*$`, "mu"), `mkdocs.yml declares the ${name} fence, which no page uses`)
  }
})

test("no source exports a name only its own file uses", () => {
  // Greenfield: a name that no other module reads is dead weight in a greenfield repository. A public constant the
  // tests read stays, because the tests are another module.
  const sources = sourceFiles("src")
  const readers = [...sources, ...sourceFiles("test"), ...sourceFiles("scripts")]
  const text = new Map(readers.map((path) => [path, read(path)]))
  const dead: string[] = []
  for (const path of sources) {
    for (const match of read(path).matchAll(/^export (?:async )?(?:const|function|interface|type|class) (\w+)/gmu)) {
      const name = match[1] ?? ""
      const word = new RegExp(`\\b${name}\\b`, "u")
      const used = readers.some((other) => other !== path && word.test(text.get(other) ?? ""))
      if (!used) dead.push(`${path}: ${name}`)
    }
  }
  assert.deepEqual(dead, [], "these names are exported but read nowhere else")
})
