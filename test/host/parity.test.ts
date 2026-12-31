/**
 * The remaining capability surface on the real OpenCode 2.6.7 host.
 *
 * The contract's `createHost` loads the built entry in the embedded host with two aliases. A status reason is read from
 * OpenCode's own server list, so "OpenCode lists no such server" would mean the per-alias entry was never registered;
 * the live server answers `Unauthorized` here because this VM has no OAuth.
 */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { createHost } from "@we-the-rebel-alliance/plugin-contract/kit"
import { PROBE_INPUTS } from "../support/replay-inputs.ts"

const root = fileURLToPath(new URL("../..", import.meta.url))


interface StatusAnswer {
  readonly state: string
  readonly accounts: readonly { readonly alias: string; readonly state: string; readonly reason?: string }[]
  readonly nextStep: string | null
}

interface ProbeAnswer {
  readonly source: string
  readonly account: string
  readonly owner: { readonly id: string; readonly label: string; readonly verified: boolean }
  readonly trust: string
}

test("status, probe and both per-alias server entries answer on the real 2.6.7 host", async () => {
  const project = mkdtempSync(join(tmpdir(), "openrouter-parity-"))
  const environment = ["HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME"] as const
  const saved = new Map(environment.map((key) => [key, process.env[key]]))
  process.env.HOME = project
  process.env.XDG_CONFIG_HOME = join(project, "c")
  process.env.XDG_CACHE_HOME = join(project, "k")
  process.env.XDG_DATA_HOME = join(project, "d")
  process.env.XDG_STATE_HOME = join(project, "s")

  const host = await createHost({
    directory: root,
    version: "2.6.7",
    pluginId: "openrouter",
    options: { accounts: { work: {}, personal: {} } },
    timeoutMs: 30_000,
  })
  try {
    assert.equal(host.refusal, undefined)
    assert.equal(host.failure, undefined)
    assert.deepEqual(
      host.tools.map((tool) => tool.permission).sort(),
      [
        "openrouter.accounts_list",
        "openrouter.batches",
        "openrouter.commit_batch",
        "openrouter.commit_decision",
        "openrouter.commit_image",
        "openrouter.commit_message",
        "openrouter.commit_speech",
        "openrouter.commit_transcription",
        "openrouter.commit_video",
        "openrouter.credits",
        "openrouter.keys",
        "openrouter.models",
        "openrouter.plan_batch",
        "openrouter.plan_decision",
        "openrouter.plan_image",
        "openrouter.plan_message",
        "openrouter.plan_speech",
        "openrouter.plan_transcription",
        "openrouter.plan_video",
        "openrouter.presets",
        "openrouter.probe",
        "openrouter.providers",
        "openrouter.status",
      ],
    )

    const status = await host.call("status", {})
    assert.equal(status.ok, true)
    if (!status.ok) return
    const answer = status.output as StatusAnswer
    assert.equal(answer.accounts.length, 2)
    assert.deepEqual(answer.accounts.map((account) => account.alias), ["work", "personal"])
    for (const account of answer.accounts) {
      assert.ok(["ready", "needs_sign_in", "error"].includes(account.state), `${account.alias}: ${account.state}`)
      assert.notEqual(account.reason, "OpenCode lists no such server", `${account.alias} has no registered MCP server`)
    }

    const probe = await host.call("probe", { account: "work" })
    assert.equal(probe.ok, true)
    if (!probe.ok) return
    assert.deepEqual(probe.output as ProbeAnswer, {
      source: "credits",
      account: "work",
      owner: { id: "mcp:openrouter-work", label: "OpenRouter (work)", verified: false },
      trust: "untrusted",
    })

    // A spend preview answers on the real host without reaching OpenRouter: the aliases' servers are not signed in, so a
    // commit that ran the vendor's tool would refuse with NEEDS_SIGN_IN, and a preview must never do that.
    const preview = await host.call("plan_image", { account: "work", model: "openai/gpt-5-mini", prompt: "A lighthouse." })
    assert.equal(preview.ok, true)
    if (!preview.ok) return
    const planned = preview.output as {
      planId: string
      method: string
      changes: string[]
      cost: { readonly kind: "unknown"; readonly unit: "calls"; readonly limit?: number; readonly note?: string }
      trust: string
      output: {
        target: { account: string }
        request: Record<string, unknown>
        spend_bound: { unit: string; max: number }
        cost_detail: string
      }
    }
    assert.equal(planned.method, "commit_image")
    assert.match(planned.planId, /^[A-Za-z0-9_-]{10,}$/)
    assert.ok(planned.changes.length > 0 && planned.changes.every((line) => line.length <= 500))
    assert.deepEqual(planned.cost, {
      kind: "unknown",
      unit: "calls",
      limit: 1,
      note: "OpenRouter's USD price is unknown at preview; one vendor call is bounded by spend_bound.",
    })
    assert.match(planned.output.cost_detail, /Hard request bound/)
    assert.match(planned.output.cost_detail, /runs the confirmed OpenRouter tool once/)
    assert.equal(planned.trust, "untrusted")
    assert.equal(planned.output.target.account, "work")
    assert.deepEqual(planned.output.request, { model: "openai/gpt-5-mini", prompt: "A lighthouse." })
    assert.deepEqual([planned.output.spend_bound.unit, planned.output.spend_bound.max], ["images", 1])

    // Every one of the seven plans works on the real host without a provider call, and every denied commit is refused
    // before dispatch. The host has no live provider credential, so any provider fetch would appear in providerRefusals.
    for (const [plan, input] of Object.entries(PROBE_INPUTS)) {
      const commit = `commit_${plan.slice("plan_".length)}`
      const planned = await host.call(plan, { account: "work", ...input })
      assert.equal(planned.ok, true, `${plan}: ${JSON.stringify(planned)}`)
      if (!planned.ok) continue
      const planId = String((planned.output as { readonly planId?: unknown }).planId)
      assert.match(planId, /^[A-Za-z0-9_-]{10,}$/, plan)
      const denied = await host.call(commit, { planId }, { rules: [{ action: `openrouter.${commit}`, resource: "*", effect: "deny" }] })
      assert.equal(denied.ok, false, commit)
      if (!denied.ok) assert.equal(denied.code, "PERMISSION_DENIED", commit)
    }
    assert.deepEqual(host.providerRefusals, [], "planning and denied commits must make no provider request")
  } finally {
    await host.close()
    for (const key of environment) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(project, { recursive: true, force: true })
  }
})
