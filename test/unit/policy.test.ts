/**
 * Allow-by-default permissions under `access: "all"`, with `ask-changes` asking and `read-only` denying every
 * mutating method and pass-through tool. No method carries a stale `effect: "ask"`; only `effect: "deny"` and explicit
 * user OpenCode rules narrow the generated rules further.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate, rulesFor, toolAction } from "@we-the-rebel-alliance/plugin-contract/access"
import { manifest } from "../../src/manifest.ts"

/** The aliases the fixture and the T1 host use, including the default account. */
const ALIASES = ["default", "work", "personal"] as const

test("the manifest declares send-feedback as a send with no stale effect ask", () => {
  assert.deepEqual(manifest.methods["mcp:send-feedback"], {
    class: "send",
    accounts: "optional",
    operations: ["send-feedback"],
  })
})

test("send-feedback follows the access table: allow at all, ask at ask-changes, deny under read-only", () => {
  const cases = [
    ["all", "allow"],
    ["ask-changes", "ask"],
    ["read-only", "deny"],
  ] as const

  for (const [level, expected] of cases) {
    const defaultRules = rulesFor(manifest, level)
    const defaultRule = defaultRules.find((rule) => rule.action === toolAction("openrouter", "send-feedback"))
    assert.deepEqual(defaultRule, { action: "openrouter_send-feedback", resource: "*", effect: expected })
    assert.equal(evaluate(defaultRules, toolAction("openrouter", "send-feedback")), expected)

    const rules = rulesFor(manifest, level, ALIASES)
    for (const server of ["openrouter", "openrouter-work", "openrouter-personal"]) {
      const wildcardIndex = rules.findIndex((rule) => rule.action === toolAction(server, "*"))
      const specificIndex = rules.findIndex((rule) => rule.action === toolAction(server, "send-feedback"))
      assert.equal(wildcardIndex, -1, `${server}_* wildcard rule is not declared at ${level}`)
      assert.ok(specificIndex >= 0, `${server}_send-feedback rule missing at ${level}`)
      assert.deepEqual(rules[specificIndex], { action: `${server}_send-feedback`, resource: "*", effect: expected })
      assert.equal(evaluate(rules, toolAction(server, "send-feedback")), expected)
    }
  }
})

test("a concrete read still runs at every level, while a tool added later matches no rule", () => {
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const rules = rulesFor(manifest, level, ALIASES)
    assert.equal(evaluate(rules, toolAction("openrouter-work", "list-models")), "allow", level)
    assert.equal(rules.some((rule) => rule.action === toolAction("openrouter-work", "a-tool-added-later")), false, level)
    assert.equal(evaluate(rules, toolAction("openrouter-work", "a-tool-added-later")), "ask", level)
  }
})

// ── The spend actions ──────────────────────────────────────────────────

/** The seven commits a spend action runs, in the manifest's order. */
const COMMITS = manifest.actions.map((action) => action.commit)

test("every spend commit allows at all, asks under ask-changes, and is off under read-only", () => {
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const expected = level === "all" ? "allow" : level === "ask-changes" ? "ask" : "deny"
    const rules = rulesFor(manifest, level, ALIASES)
    for (const method of COMMITS) {
      assert.equal(evaluate(rules, `openrouter.${method}`), expected, `${method} at ${level}`)
      assert.equal(manifest.methods[method]?.effect, undefined, `${method} carries no stale effect ask`)
    }
  }
})

test("every spend preview is a read that runs at every level, so a person can always see the cost first", () => {
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const rules = rulesFor(manifest, level, ALIASES)
    for (const action of manifest.actions) {
      assert.equal(evaluate(rules, `openrouter.${action.preview}`), "allow", `${action.preview} at ${level}`)
    }
  }
})

test("every snapshot source read runs at every level, because each spends nothing", () => {
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const rules = rulesFor(manifest, level, ALIASES)
    for (const source of manifest.sources) {
      assert.equal(evaluate(rules, `openrouter.${source.method}`), "allow", `${source.method} at ${level}`)
    }
  }
})

test("every action-backed raw paid tool is allow-by-default at all, asks under ask-changes and is denied under read-only", () => {
  const billed = ["send-message", "send-batch", "send-decision", "transcribe-audio", "generate-image", "generate-speech", "generate-video"]
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const expected = level === "all" ? "allow" : level === "ask-changes" ? "ask" : "deny"
    for (const tool of billed) {
      assert.equal(manifest.methods[`mcp:${tool}`]?.effect, undefined, tool)
      assert.equal(evaluate(rulesFor(manifest, level, ALIASES), toolAction("openrouter-work", tool)), expected, `${tool} at ${level}`)
    }
  }
})

test("the manifest declares no stale effect ask on any method", () => {
  const asks = Object.entries(manifest.methods).filter(([, item]) => item.effect === "ask").map(([name]) => name)
  assert.deepEqual(asks, [])
})
