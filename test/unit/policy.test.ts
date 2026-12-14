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

/** The aliases the fixture and the T1 host use, so every per-alias rule is generated. */
const ALIASES = ["work", "personal"] as const

test("the manifest declares send-feedback as a send that asks first", () => {
  assert.deepEqual(manifest.methods["mcp:send-feedback"], {
    class: "send",
    accounts: "optional",
    operations: ["send-feedback"],
    effect: "ask",
  })
})

test("send-feedback asks under access all for the default account and every alias", () => {
  const rules = rulesFor(manifest, "all", ALIASES)
  for (const server of ["openrouter", "openrouter-work", "openrouter-personal"]) {
    const effect = evaluate(rules, toolAction(server, "send-feedback"))
    assert.equal(effect, "ask", `${server}_send-feedback runs as ${effect} at access all, and must ask`)
  }
})

test("the ask survives the mcp wildcard, because a specific rule comes after it", () => {
  const rules = rulesFor(manifest, "all", ALIASES)
  // A tool OpenRouter adds later is written `mcp:*` with `effect: "ask"`; the reviewed row must not be widened by it.
  assert.equal(evaluate(rules, toolAction("openrouter-work", "send-feedback")), "ask")
  assert.equal(evaluate(rules, toolAction("openrouter-work", "a-tool-added-later")), "ask")
})

test("a read still runs under access all, so the ask fences only the send", () => {
  const rules = rulesFor(manifest, "all", ALIASES)
  assert.equal(evaluate(rules, toolAction("openrouter-work", "list-models")), "allow")
  assert.equal(evaluate(rules, toolAction("openrouter-work", "send-message")), "ask")
})
