/**
 * The reviewed concrete expansion of OpenRouter's hosted MCP tools.
 *
 * The fixture is the reviewed policy expectation; the manifest and the access rules must match it. A concrete read or
 * recipe keeps its reviewed class and effect, and a concrete billing or send keeps its ask.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { evaluate, rulesFor, toolAction } from "@we-the-rebel-alliance/plugin-contract/access"
import { manifest } from "../../src/manifest.ts"

interface ExpansionTool {
  readonly tool: string
  readonly class: string
  readonly effect?: string
}

interface ExpansionFixture {
  readonly $comment: string
  readonly provenance: string
  readonly unreviewed: { readonly tool: string; readonly class: string; readonly effect: string }
  readonly tools: readonly ExpansionTool[]
}

const fixture = JSON.parse(readFileSync(new URL("../../fixtures/beta/mcp-expansion.json", import.meta.url), "utf8")) as ExpansionFixture
const ALIASES = ["default", "work", "personal"] as const
const SERVER = (alias: string) => (alias === "default" ? "openrouter" : `openrouter-${alias}`)

test("the manifest carries exactly the reviewed concrete MCP expansion and no wildcard row", () => {
  assert.equal(fixture.provenance, "synthetic")
  assert.equal(fixture.tools.length, 31)
  assert.equal(new Set(fixture.tools.map((entry) => entry.tool)).size, 31)
  const concrete = Object.keys(manifest.methods).filter((method) => method.startsWith("mcp:") && method !== "mcp:*")
  assert.deepEqual(concrete.map((method) => method.slice("mcp:".length)).sort(), fixture.tools.map((entry) => entry.tool).sort())
  for (const expected of fixture.tools) {
    const row = manifest.methods[`mcp:${expected.tool}`]
    assert.ok(row !== undefined, expected.tool)
    assert.equal(row.class, expected.class, expected.tool)
    assert.equal(row.effect, expected.effect, expected.tool)
    assert.equal(row.accounts, "optional", expected.tool)
    assert.deepEqual(row.operations, [expected.tool], expected.tool)
  }
  assert.equal(manifest.methods["mcp:*"], undefined)
})

test("every reviewed concrete tool keeps its class and effect at every access level", () => {
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const rules = rulesFor(manifest, level, ALIASES)
    for (const alias of ALIASES) {
      const server = SERVER(alias)
      for (const expected of fixture.tools) {
        const row = manifest.methods[`mcp:${expected.tool}`]
        assert.ok(row !== undefined)
        const wanted =
          expected.effect === "deny"
            ? "deny"
            : expected.class === "read"
              ? expected.effect === "ask"
                ? "ask"
                : "allow"
              : level === "all"
                ? expected.effect === "ask"
                  ? "ask"
                  : "allow"
                : level === "ask-changes"
                  ? "ask"
                  : "deny"
        const action = toolAction(server, expected.tool)
        const specificIndex = rules.findIndex((rule) => rule.action === action)
        assert.ok(specificIndex >= 0, `${action} rule missing at ${level}`)
        assert.equal(evaluate(rules, action), wanted, `${action} at ${level}`)
      }
    }
  }
})

test("a tool added later matches no rule and asks by default on every alias", () => {
  const tool = fixture.unreviewed.tool
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const rules = rulesFor(manifest, level, ALIASES)
    for (const alias of ALIASES) {
      const server = SERVER(alias)
      assert.equal(evaluate(rules, toolAction(server, tool)), "ask", `${server}_${tool} at ${level}`)
    }
  }
})
