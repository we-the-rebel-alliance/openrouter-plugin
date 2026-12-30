import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import type { Plugin } from "@opencode/plugin"
import { fileURLToPath } from "node:url"
import { manifest } from "../../src/manifest.ts"
import { readSkills, registerSkills } from "../../src/skills.ts"

const root = fileURLToPath(new URL("../..", import.meta.url))

/** A temporary `skills/` directory holding one file per entry. */
function fixture(files: Readonly<Record<string, string>>): string {
  const directory = mkdtempSync(join(tmpdir(), "plugin-skills-"))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(directory, name), { recursive: true })
    writeFileSync(join(directory, name, "SKILL.md"), text)
  }
  return directory
}

test("the packaged skills are checked with their names, descriptions and bodies", () => {
  const skills = readSkills()
  assert.deepEqual(skills.map((skill) => skill.id), ["openrouter", "openrouter-evaluate", "openrouter-images", "openrouter-troubleshoot"])
  const skill = skills.find((candidate) => candidate.id === "openrouter")
  assert.ok(skill !== undefined)
  assert.equal(skill.name, "openrouter")
  assert.match(skill.description, /^Find and compare OpenRouter models/)
  assert.match(skill.description, /openrouter-evaluate, openrouter-images or openrouter-troubleshoot/)
  assert.match(skill.content, /^# OpenRouter research and integration\n/)
  assert.equal(skill.content.includes("---"), false)
  assert.equal(skill.path, join(root, "skills", "openrouter", "SKILL.md"))
})

test("YAML block scalars are folded, literal or stripped as YAML specifies", () => {
  const cases: readonly [string, string, string][] = [
    ["folded", ">", "first line second line\n"],
    ["literal", "|", "first line\nsecond line\n"],
    ["folded-strip", ">-", "first line second line"],
    ["literal-strip", "|-", "first line\nsecond line"],
  ]
  for (const [name, marker, expected] of cases) {
    const directory = fixture({ [name]: `---\nname: ${name}\ndescription: ${marker}\n  first line\n  second line\n---\n\n# Body\n` })
    try {
      assert.equal(readSkills(directory)[0]?.description, expected, name)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }
  const empty = fixture({ empty: "---\nname: empty\ndescription: >\n---\n\n# Body\n" })
  try {
    assert.throws(() => readSkills(empty), /has no frontmatter description/)
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
  const marker = fixture({ marker: "---\nname: marker\ndescription: '>'\n---\n\n# Body\n" })
  try {
    assert.throws(() => readSkills(marker), /only a block marker/)
  } finally {
    rmSync(marker, { recursive: true, force: true })
  }
  const broken = fixture({ broken: "---\nname: broken\ndescription: [unclosed\n---\n\n# Body\n" })
  try {
    assert.throws(() => readSkills(broken), /has frontmatter that is not valid YAML/)
  } finally {
    rmSync(broken, { recursive: true, force: true })
  }
})

test("a skill file must have the frontmatter shape the plugin registers", () => {
  const cases: readonly [string, Readonly<Record<string, string>>, RegExp][] = [
    ["no frontmatter", { broken: "# Broken\n" }, /SCHEMA_VIOLATION: skills\/broken\/SKILL.md has no frontmatter\. Next step: /],
    ["no name", { broken: "---\ndescription: A description.\n---\n\n# Body\n" }, /has no frontmatter name/],
    ["another name", { broken: "---\nname: other\ndescription: A description.\n---\n\n# Body\n" }, /names "other", not its directory "broken"/],
    ["no description", { broken: "---\nname: broken\n---\n\n# Body\n" }, /has no frontmatter description/],
    ["empty content", { broken: "---\nname: broken\ndescription: A description.\n---\n\n" }, /has no content below its frontmatter/],
  ]
  for (const [name, files, expected] of cases) {
    const directory = fixture(files)
    try {
      assert.throws(() => readSkills(directory), expected, name)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }
  const missing = mkdtempSync(join(tmpdir(), "plugin-skills-"))
  try {
    mkdirSync(join(missing, "empty"), { recursive: true })
    assert.throws(() => readSkills(missing), /skills\/empty\/SKILL.md is missing/)
  } finally {
    rmSync(missing, { recursive: true, force: true })
  }
  const none = mkdtempSync(join(tmpdir(), "plugin-skills-"))
  try {
    assert.throws(() => readSkills(none), /skills\/ holds no <name>\/SKILL\.md/)
  } finally {
    rmSync(none, { recursive: true, force: true })
  }
})

test("every skill reference names an installed plugin method or a reviewed MCP tool", () => {
  const skills = readSkills()
  for (const skill of skills) {
    assert.ok(skill.description.length <= 300, `${skill.id} description is ${skill.description.length} characters`)
    assert.equal(skill.description.includes("\n"), false, `${skill.id} description spans more than one line`)
    for (const match of skill.content.matchAll(/tools\.openrouter\.([a-z][a-z0-9_]*)/gu)) {
      const method = match[1] ?? ""
      assert.ok(Object.hasOwn(manifest.methods, method), `${skill.id} names missing method ${method}`)
      assert.equal(method.startsWith("mcp:"), false, `${skill.id} names an MCP row as a plugin method`)
    }
    for (const match of skill.content.matchAll(/tools\["openrouter(?:-[a-z0-9]+)?"\]\["([a-z0-9-]+)"\]/gu)) {
      const tool = match[1] ?? ""
      assert.ok(Object.hasOwn(manifest.methods, `mcp:${tool}`), `${skill.id} names missing MCP tool ${tool}`)
    }
  }
})

test("skills cover catalogue prices, private accounts, bounded billing, refusal recovery and host limits", () => {
  const byId = new Map(readSkills().map((skill) => [skill.id, skill]))
  const main = byId.get("openrouter")?.content ?? ""
  assert.match(main, /list-models/)
  assert.match(main, /list-model-endpoints/)
  assert.match(main, /list-providers/)
  assert.match(main, /prompt and completion\s+prices/)
  assert.match(main, /private account snapshot/)
  assert.match(main, /no supported filters or\s+params/)
  assert.match(main, /declined or blocked change is final/)
  assert.match(main, /tool OpenRouter adds later\s+matches no declared row/)
  assert.match(main, /OpenCode is not 2\.6\.7/)
  assert.match(main, /`probe`, every snapshot read.*optional `account`/s)
  assert.match(main, /`accounts_list` and every `commit_<kind>` take none/)
  assert.match(main, /shared MCP guard/)
  assert.match(main, /kind: "unknown", unit: "calls", limit, note/)
  assert.match(main, /unknown-price\s+`cost` shape/)
  assert.match(main, /no local host USD ceiling/)
  assert.match(main, /when `total_cost` is absent or unconvertible, the answer is still returned without\s+`usage`/)
  const evaluate = byId.get("openrouter-evaluate")?.content ?? ""
  assert.match(evaluate, /bounded/)
  assert.match(evaluate, /access table/)
  assert.match(evaluate, /Never retry a spending call\s+automatically/)
  assert.match(evaluate, /uncertain/)
  assert.match(evaluate, /get-generation/)
  assert.match(evaluate, /another alias after an\s+error/)
  assert.match(evaluate, /max_tokens/)
  assert.match(evaluate, /kind: "unknown", unit: "calls", limit, note/)
  assert.match(evaluate, /no local host USD ceiling/)
  const images = byId.get("openrouter-images")?.content ?? ""
  assert.match(images, /plan_image/)
  assert.match(images, /commit_transcription/)
  assert.match(images, /get-video/)
  assert.match(images, /never switch\s+aliases/)
  assert.match(images, /access table/)
  assert.match(images, /audio_base64/)
  assert.match(images, /kind: "unknown", unit: "calls", limit, note/)
  assert.match(images, /When `total_cost` is absent or unconvertible, the answer is still returned without `usage`/)
  const troubleshoot = byId.get("openrouter-troubleshoot")?.content ?? ""
  assert.match(troubleshoot, /ACCOUNT_REQUIRED/)
  assert.match(troubleshoot, /ACCOUNT_UNKNOWN/)
  assert.match(troubleshoot, /read `status` again to confirm\s+recovery/)
  assert.match(troubleshoot, /declined or\s+blocked ask is final/)
  assert.match(troubleshoot, /tool OpenRouter adds later matches no declared row/)
  assert.match(troubleshoot, /HOST_UNTESTED/)
  assert.match(troubleshoot, /nothing was dispatched[\s\S]+outcome is uncertain/)
  assert.match(troubleshoot, /no local host USD ceiling/)
  assert.match(troubleshoot, /reconcile with `get-current-key` or `get-credits`/)
})

test("skills cover every declared snapshot source and every declared spend action", () => {
  const content = readSkills()
    .map((skill) => skill.content)
    .join("\n")
  for (const source of manifest.sources) {
    assert.match(content, new RegExp(`\`${source.method}\``), `${source.id} names its method`)
    assert.match(content, new RegExp(source.id.replaceAll(".", "\\.")), `${source.id} is documented`)
  }
  for (const action of manifest.actions) {
    assert.match(content, new RegExp(`\`${action.preview}\``), `${action.id} names its preview`)
    assert.match(content, new RegExp(`\`${action.commit}\``), `${action.id} names its commit`)
  }
})

test("registerSkills adds every checked skill and returns a disposer", async () => {
  const added: { id: string; name: string; description?: string; path: string; content: string }[] = []
  let disposed = false
  const context = {
    skill: {
      async transform(callback: (editor: { add: (skill: (typeof added)[number]) => void }) => void) {
        callback({ add: (skill) => added.push(skill) })
        return {
          async dispose() {
            disposed = true
          },
        }
      },
    },
  } as unknown as Plugin.Context
  const registration = await registerSkills(context)
  assert.equal(added.length, 4)
  const skill = added.find((candidate) => candidate.id === "openrouter")
  assert.ok(skill !== undefined)
  assert.equal(skill.name, "openrouter")
  assert.match(skill.description ?? "", /^Find and compare OpenRouter models/)
  assert.equal(skill.path, join(root, "skills", "openrouter", "SKILL.md"))
  assert.match(skill.content, /^# OpenRouter research and integration\n/)
  await registration.dispose()
  assert.equal(disposed, true)
})
