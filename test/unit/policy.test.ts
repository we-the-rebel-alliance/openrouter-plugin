/**
 * Decision 0060 Phase 0: `send-feedback` asks first, mechanically, even at `access: "all"`.
 *
 * The manifest's `mcp:send-feedback` row carries `effect: "ask"`, so the contract's `rulesFor` derives an `ask` rule for
 * every alias under the loosest level. OpenCode evaluates that rule before the tool runs, so no agent can send feedback
 * silently at `all`. These tests read the rules the plugin generates and prove the `ask`, rather than trusting the prose.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate, rulesFor, toolAction } from "@we-the-rebel-alliance/plugin-contract/access"
import { manifest } from "../../src/manifest.ts"

/** The aliases the fixture and the T1 host use, including the default account. */
const ALIASES = ["default", "work", "personal"] as const

test("the manifest declares send-feedback as a send that asks first", () => {
  assert.deepEqual(manifest.methods["mcp:send-feedback"], {
    class: "send",
    accounts: "optional",
    operations: ["send-feedback"],
    effect: "ask",
  })
})

test("send-feedback emits an explicit ask rule after the wildcard under access all and ask-changes, and deny under read-only", () => {
  const cases = [
    ["all", "ask"],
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
      assert.ok(wildcardIndex >= 0, `${server}_* wildcard rule missing at ${level}`)
      assert.ok(specificIndex > wildcardIndex, `${server}_send-feedback must appear after ${server}_* at ${level}`)
      assert.deepEqual(rules[specificIndex], { action: `${server}_send-feedback`, resource: "*", effect: expected })
      assert.equal(evaluate(rules, toolAction(server, "send-feedback")), expected)
    }
  }
})

test("a read still runs under access all and ask-changes, so the ask fences only the send", () => {
  for (const level of ["all", "ask-changes"] as const) {
    const rules = rulesFor(manifest, level, ALIASES)
    assert.equal(evaluate(rules, toolAction("openrouter-work", "list-models")), "allow")
    assert.equal(evaluate(rules, toolAction("openrouter-work", "a-tool-added-later")), "ask")
  }
})

// ── The spend actions ──────────────────────────────────────────────────

/** The seven commits a spend action runs, in the manifest's order. */
const COMMITS = manifest.actions.map((action) => action.commit)

test("every spend commit asks at all and ask-changes, and is off under read-only", () => {
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const expected = level === "read-only" ? "deny" : "ask"
    const rules = rulesFor(manifest, level, ALIASES)
    for (const method of COMMITS) {
      assert.equal(evaluate(rules, `openrouter.${method}`), expected, `${method} at ${level}`)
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

test("the credits source read runs at every level, because it spends nothing", () => {
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const rules = rulesFor(manifest, level, ALIASES)
    assert.equal(evaluate(rules, "openrouter.credits"), "allow", `credits at ${level}`)
  }
})

test("the billed MCP tools keep their own ask beside the new actions, so a direct call is fenced too", () => {
  const billed = ["send-message", "send-batch", "send-decision", "transcribe-audio", "generate-image", "generate-speech", "generate-video"]
  for (const tool of billed) {
    assert.equal(manifest.methods[`mcp:${tool}`]?.effect, "ask", tool)
    assert.equal(evaluate(rulesFor(manifest, "all", ALIASES), toolAction("openrouter-work", tool)), "ask", tool)
  }
})
