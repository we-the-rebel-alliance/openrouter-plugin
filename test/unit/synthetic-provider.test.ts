/**
 * Deterministic synthetic-provider coverage for the beta: fake catalogue prices, per-account credits, one approved
 * bounded paid operation, a denied escalation, and an ambiguous paid outcome with no duplicate request.
 *
 * The provider double is the fake OpenCode MCP boundary in `test/support/handlers.ts`; no network, provider call,
 * credential or real account is used. Every value comes from `fixtures/beta/fake-provider.json`.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { acceptAnswer, probe, read, type ReadHost } from "@we-the-rebel-alliance/plugin-contract/read"
import { DECLINED_NEXT_STEP } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../../src/manifest.ts"
import { createProvider } from "../../src/provider/tools.ts"
import { callFor, entry, run, runtimeFor, type TestRuntime } from "../support/handlers.ts"
import { registered } from "../support/register.ts"

interface ProviderFixture {
  readonly provenance: string
  readonly accounts: Readonly<Record<string, { readonly total_credits: number; readonly total_usage: number; readonly remaining: number }>>
  readonly models: readonly { readonly id: string; readonly pricing: Readonly<Record<string, string>> }[]
  readonly endpoints: Readonly<Record<string, readonly { readonly provider: string; readonly latency_ms: number; readonly pricing: Readonly<Record<string, string>> }[]>>
  readonly providers: readonly { readonly id: string; readonly latency_ms: number }[]
  readonly paid: Readonly<Record<string, Readonly<Record<string, Record<string, unknown>>>>>
}

const fixture = JSON.parse(readFileSync(new URL("../../fixtures/beta/fake-provider.json", import.meta.url), "utf8")) as ProviderFixture
const source = manifest.sources.find((entry) => entry.id === "openrouter.credits")
if (source === undefined) throw new Error("the credits source is missing")

/** Seed one alias's credits answer from the synthetic fixture. */
function seedCredits(runtime: TestRuntime, account: "work" | "personal"): void {
  const balance = fixture.accounts[account]
  assert.ok(balance !== undefined)
  runtime.fake.accountAnswers.set(`${account}:get-credits`, {
    output: { data: { total_credits: balance.total_credits, total_usage: balance.total_usage } },
  })
}

const READ_NOW = 1_800_000_000_000

/** The synthetic host's trusted read-policy authority, bound to each query's own manifest and grant. */
const READ_POLICY: ReadHost["policy"] = {
  authority: {
    now: () => READ_NOW,
    async resolve(query) {
      return {
        ok: true,
        evidence: {
          principal: "prn_test",
          consumer: query.consumer,
          tenant: "tenant-test",
          destination: { id: query.destinationId ?? "personal-test", kind: "personal", authorized: true },
          bindingId: "bnd_test",
          plugin: query.plugin,
          package: query.package,
          version: query.version,
          source: query.source,
          account: query.account,
          manifestHash: query.manifestHash,
          consentHash: query.consentHash ?? `sha256:${"0".repeat(64)}`,
          packageHash: `sha256:${"c".repeat(64)}`,
          grantId: query.grantId,
          grantRevision: 1,
          selection: query.selection ?? { kind: "whole" },
          expiresAt: new Date(READ_NOW + 3_600_000).toISOString(),
          authorities: [],
          authorisedParams: query.params === undefined ? {} : JSON.parse(JSON.stringify(query.params)),
        },
      }
    },
  },
}

/** A read host over the real registered plugin, with no network session. */
async function readHost(runtime: TestRuntime) {
  const plugin = await registered(runtime, undefined, { permission: () => undefined })
  return {
    plugin,
    host: {
      policy: READ_POLICY,
      async openSession() {
        return { sessionID: "ses_read", close: async () => undefined }
      },
      async status() {
        return plugin.call("status", {})
      },
      async call(request: { readonly method: string; readonly sessionID: string; readonly input: Readonly<Record<string, unknown>> }) {
        return plugin.call(request.method, request.input, { sessionID: request.sessionID })
      },
    },
  }
}

test("the synthetic provider gives a deterministic model, endpoint and price comparison", async () => {
  assert.equal(fixture.provenance, "synthetic")
  assert.ok(fixture.models.length >= 3)
  const runtime = runtimeFor()
  runtime.fake.answers.set("list-models", { output: { data: fixture.models } })
  runtime.fake.answers.set("list-model-endpoints", { output: { data: fixture.endpoints["synthetic/atlas-1"] } })
  runtime.fake.answers.set("list-providers", { output: { data: fixture.providers } })

  const models = (await runtime.tools.run(callFor("work"), "list-models", {})).output as { readonly data: unknown }
  const endpoints = (await runtime.tools.run(callFor("work"), "list-model-endpoints", { model: "synthetic/atlas-1" })).output as {
    readonly data: unknown
  }
  const providers = (await runtime.tools.run(callFor("work"), "list-providers", {})).output as { readonly data: unknown }

  assert.deepEqual(models.data, fixture.models)
  assert.deepEqual(endpoints.data, fixture.endpoints["synthetic/atlas-1"])
  assert.deepEqual(providers.data, fixture.providers)
  assert.deepEqual(runtime.fake.calls.map((call) => [call.account, call.tool]), [
    ["work", "list-models"],
    ["work", "list-model-endpoints"],
    ["work", "list-providers"],
  ])
  assert.deepEqual(runtime.fake.calls[1]?.input, { model: "synthetic/atlas-1" })

  // An independent comparison over the observed fake answers: cheapest prompt price and fastest endpoint differ.
  const byPrompt = [...fixture.models].sort((left, right) => Number(left.pricing.prompt) - Number(right.pricing.prompt))
  assert.equal(byPrompt[0]?.id, "synthetic/echo-mini")
  const atlas = fixture.endpoints["synthetic/atlas-1"] ?? []
  const cheapest = [...atlas].sort((left, right) => Number(left.pricing.prompt) - Number(right.pricing.prompt))[0]
  const fastest = [...atlas].sort((left, right) => left.latency_ms - right.latency_ms)[0]
  assert.equal(cheapest?.provider, "harbour-cheap")
  assert.equal(fastest?.provider, "harbour-fast")
  assert.notEqual(cheapest?.provider, fastest?.provider)
})

test("credits are read per private account, with no undeclared filter and no credential field", async () => {
  assert.equal(source.private, true)
  assert.equal(source.category, "work")
  assert.deepEqual(source.operations, ["get-credits"])
  assert.equal(source.scope, undefined)
  assert.equal(source.params, undefined)
  assert.deepEqual(source.signals, ["bus"])

  for (const account of ["work", "personal"] as const) {
    const runtime = runtimeFor()
    seedCredits(runtime, account)
    const { plugin, host } = await readHost(runtime)
    try {
      const grant = { consumer: "consumer:synthetic", source: source.id, account, manifestHash: plugin.installed.hash }
      const outcome = await read(host, {
        installed: plugin.installed,
        source: source.id,
        grant,
        consumer: grant.consumer,
        policy: { grantId: "grn_test" },
        context: { now: READ_NOW, timeZone: "UTC" },
      })
      assert.equal(outcome.ok, true, JSON.stringify(outcome))
      if (!outcome.ok || outcome.kind !== "snapshot") return
      assert.equal(outcome.snapshot.data.value, fixture.accounts[account]?.remaining)
      assert.equal(outcome.snapshot.data.label, "Credit remaining")
      assert.equal(outcome.snapshot.trust, "untrusted")
      assert.equal(JSON.stringify(outcome.snapshot).includes("sk-or"), false)
      assert.deepEqual(runtime.fake.calls.map((call) => [call.account, call.tool]), [[account, "get-credits"]])

      // The grant names no scope because the source has no supported filters; a request for an undeclared filter is
      // refused before the provider is called.
      const before = runtime.fake.calls.length
      const filtered = await read(host, {
        installed: plugin.installed,
        source: source.id,
        grant,
        consumer: grant.consumer,
        policy: { grantId: "grn_test" },
        scope: { undeclared: ["value"] },
        context: { now: READ_NOW, timeZone: "UTC" },
      })
      assert.equal(filtered.ok, false)
      if (!filtered.ok) assert.equal(filtered.failure.code, "SCHEMA_VIOLATION")
      const withParams = await read(host, {
        installed: plugin.installed,
        source: source.id,
        grant,
        consumer: grant.consumer,
        policy: { grantId: "grn_test" },
        params: { undeclared: "value" },
        context: { now: READ_NOW, timeZone: "UTC" },
      })
      assert.equal(withParams.ok, false)
      if (!withParams.ok) assert.equal(withParams.failure.code, "SCHEMA_VIOLATION")
      const disabled = await read(host, {
        installed: plugin.installed,
        source: source.id,
        grant: { ...grant, disabled: true },
        consumer: grant.consumer,
        policy: { grantId: "grn_test" },
        context: { now: READ_NOW, timeZone: "UTC" },
      })
      assert.equal(disabled.ok, false)
      if (!disabled.ok) assert.equal(disabled.failure.code, "SOURCE_DISABLED")
      const stale = await read(host, {
        installed: plugin.installed,
        source: source.id,
        grant: { ...grant, manifestHash: `sha256:${"0".repeat(64)}` },
        consumer: grant.consumer,
        policy: { grantId: "grn_test" },
        context: { now: READ_NOW, timeZone: "UTC" },
      })
      assert.equal(stale.ok, false)
      if (!stale.ok) assert.equal(stale.failure.code, "PERMISSION_DENIED")
      assert.equal(runtime.fake.calls.length, before, "a refused read must not call the provider")
    } finally {
      await plugin.dispose()
    }
  }

  // A snapshot answer naming another account is refused, even before a consumer sees it.
  const accepted = acceptAnswer(source, "work", {
    account: "personal",
    data: { label: "Credit remaining", value: 0, unit: "USD" },
    asOf: "2026-12-22T12:00:00.000Z",
    trust: "untrusted",
  })
  assert.equal(accepted.ok, false)
  if (!accepted.ok) assert.equal(accepted.failure.code, "ACCOUNT_MISMATCH")
})

test("the public models snapshot reads through the real register", async () => {
  const runtime = runtimeFor()
  runtime.fake.answers.set("list-models", { output: { data: fixture.models } })
  const { plugin, host } = await readHost(runtime)
  try {
    const source = manifest.sources.find((entry) => entry.id === "openrouter.models")
    assert.ok(source !== undefined)
    const grant = { consumer: "consumer:synthetic", source: source.id, account: "work", manifestHash: plugin.installed.hash }
    const outcome = await read(host, {
      installed: plugin.installed,
      source: source.id,
      grant,
      consumer: grant.consumer,
      policy: { grantId: "grn_test" },
      context: { now: READ_NOW, timeZone: "UTC" },
    })
    assert.equal(outcome.ok, true, JSON.stringify(outcome))
    if (!outcome.ok || outcome.kind !== "snapshot") return
    const data = outcome.snapshot.data as { readonly rows: readonly unknown[] }
    assert.equal(data.rows.length, fixture.models.length)
    assert.equal(outcome.snapshot.trust, "untrusted")
    assert.deepEqual(runtime.fake.calls.map((call) => [call.account, call.tool]), [["work", "list-models"]])
  } finally {
    await plugin.dispose()
  }
})

test("every source probe names its source through the real register", async () => {
  const runtime = runtimeFor()
  const { plugin, host } = await readHost(runtime)
  try {
    for (const source of manifest.sources) {
      const outcome = await probe(host, { installed: plugin.installed, source: source.id, account: "work" })
      assert.equal(outcome.ok, true, `${source.id}: ${JSON.stringify(outcome)}`)
      if (!outcome.ok) continue
      assert.equal(outcome.answer.source, source.input?.source, source.id)
      assert.equal(outcome.answer.owner.id, "mcp:openrouter-work", source.id)
      assert.equal(outcome.answer.trust, "untrusted", source.id)
    }
  } finally {
    await plugin.dispose()
  }
})

test("an alias that needs sign-in recovers when reconnected, without changing another", async () => {
  const entries = [entry("work"), entry("personal", "needs_auth", "expired")]
  const runtime = runtimeFor(entries)
  const before = (await run(runtime, "status", {})) as { readonly state: string; readonly accounts: readonly { readonly alias: string; readonly state: string }[] }
  assert.equal(before.state, "needs_sign_in")
  assert.equal(before.accounts.find((account) => account.alias === "personal")?.state, "needs_sign_in")
  entries.splice(0, entries.length, entry("work"), entry("personal"))
  const after = (await run(runtime, "status", {})) as typeof before
  assert.equal(after.state, "ready")
  assert.deepEqual(after.accounts.map((account) => [account.alias, account.state]), [
    ["work", "ready"],
    ["personal", "ready"],
  ])
})

test("the provider runner executes a failed call once, without its own retry loop or alias fallback", async () => {
  const attempts: { readonly account: string; readonly tool: string }[] = []
  const provider = createProvider(
    {
      list: async () => [
        {
          id: "openrouter-work_list-models",
          async execute() {
            attempts.push({ account: "work", tool: "list-models" })
            throw new Error("synthetic temporary failure")
          },
        },
        {
          id: "openrouter-personal_list-models",
          async execute() {
            attempts.push({ account: "personal", tool: "list-models" })
            return { output: {} }
          },
        },
      ],
    },
    { list: async () => ({ data: [entry("work"), entry("personal")] }) },
  )
  await assert.rejects(
    () => provider.run(callFor("work"), "list-models", {}),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      assert.match(message, /^UNAVAILABLE: OpenRouter's list-models failed for work/)
      return true
    },
  )
  assert.deepEqual(attempts, [{ account: "work", tool: "list-models" }], "no retry and no fallback to another alias")
})

test("one approved bounded synthetic paid operation runs once, and a replay returns the first result", async () => {
  const runtime = runtimeFor()
  const paid = fixture.paid["work"]?.["generate-image"]
  assert.ok(paid !== undefined)
  runtime.fake.accountAnswers.set("work:generate-image", { output: paid })
  const approvals: string[] = []
  const plugin = await registered(runtime, undefined, {
    permission: (assertion) => {
      approvals.push(`${assertion.action}@${assertion.resources.join(",")}`)
    },
  })
  try {
    const preview = (await plugin.invokeTool(
      "plan_image",
      { account: "work", model: "synthetic/atlas-1", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9" },
      { codemode: true },
    )) as {
      readonly planId: string
      readonly method: string
      readonly cost: { readonly kind: "unknown"; readonly unit: "calls"; readonly limit?: number; readonly note?: string }
      readonly changes: readonly string[]
      readonly output: { readonly spend_bound: { readonly unit: string; readonly max: number }; readonly request: Record<string, unknown>; readonly cost_detail: string }
    }
    assert.equal(preview.method, "commit_image")
    assert.match(preview.planId, /^[A-Za-z0-9_-]{10,}$/)
    assert.deepEqual(preview.cost, {
      kind: "unknown",
      unit: "calls",
      limit: 1,
      note: "OpenRouter's USD price is unknown at preview; one vendor call is bounded by spend_bound.",
    })
    assert.match(preview.output.cost_detail, /Hard request bound/)
    assert.match(preview.output.cost_detail, /runs the confirmed OpenRouter tool once/)
    assert.match(preview.output.cost_detail, /USD price is unknown at preview/)
    const previewPrice = (preview.output as Record<string, unknown>).price as Record<string, unknown>
    assert.equal(previewPrice.status, "unresolved")
    assert.equal("usd_micros" in previewPrice, false)
    assert.deepEqual([preview.output.spend_bound.unit, preview.output.spend_bound.max], ["images", 1])
    assert.deepEqual(preview.output.request, { model: "synthetic/atlas-1", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9" })
    assert.ok(preview.changes.length > 0)
    assert.equal(runtime.fake.calls.length, 0, "the preview must not reach the provider")

    const committed = (await plugin.invokeTool("commit_image", { planId: preview.planId }, { codemode: true })) as Record<string, unknown>
    assert.equal(runtime.fake.calls.length, 1)
    assert.deepEqual(runtime.fake.calls.map((call) => call.tool), ["generate-image"])
    assert.deepEqual(runtime.fake.calls[0], {
      account: "work",
      tool: "generate-image",
      input: { model: "synthetic/atlas-1", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9" },
    })
    assert.equal(committed["account"], "work")
    assert.equal(committed["trust"], "untrusted")
    const committedOutput = committed["output"] as Record<string, unknown>
    assert.equal(committedOutput.id, "gen-synthetic-image-1")
    const usage = committedOutput.usage as Record<string, unknown>
    assert.equal(usage.status, "measured")
    assert.equal(usage.currency, "USD")
    assert.equal(usage.usd_micros, 40000)
    assert.equal(usage.source, "provider answer total_cost for generate-image")
    assert.ok(approvals.includes("openrouter.commit_image@work:generate-image"))
    assert.equal(approvals.filter((entry) => entry.startsWith("openrouter.commit_image@")).length, 1, "one approved commitment")

    const replayed = (await plugin.invokeTool("commit_image", { planId: preview.planId }, { codemode: true })) as Record<string, unknown>
    assert.deepEqual(replayed, committed)
    assert.equal(runtime.fake.calls.length, 1, "a completed plan replay must not reach the provider again")
  } finally {
    await plugin.dispose()
  }
})

test("a denied commit is final, reports no provider effect, and does not become another action", async () => {
  const runtime = runtimeFor()
  const plugin = await registered(runtime, undefined, {
    permission: (assertion) => {
      if (assertion.action === "openrouter.commit_image") throw new Error("the person declined this change")
    },
  })
  try {
    const preview = (await plugin.invokeTool(
      "plan_image",
      { account: "work", model: "synthetic/atlas-1", prompt: "A lighthouse at dusk." },
      { codemode: false },
    )) as { readonly planId: string }
    await assert.rejects(
      () => plugin.invokeTool("commit_image", { planId: preview.planId }, { codemode: false }),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        assert.match(message, /^PERMISSION_DENIED: /)
        assert.ok(message.includes(DECLINED_NEXT_STEP))
        assert.equal(/another session|another access level|another tool/i.test(message.replace(DECLINED_NEXT_STEP, "")), false)
        return true
      },
    )
    assert.equal(runtime.fake.calls.length, 0, "a denied commit must not reach the provider")
    await assert.rejects(
      () => plugin.invokeTool("commit_message", { planId: preview.planId }, { codemode: false }),
      (error: unknown) => error instanceof Error && /^PLAN_INVALID: /.test(error.message),
    )
    assert.equal(runtime.fake.calls.length, 0, "a plan for one action cannot become another")
  } finally {
    await plugin.dispose()
  }
})

test("a paid failure before the provider call records an uncertain outcome and never retries", async () => {
  const runtime = runtimeFor(undefined, {
    tools: createProvider({ list: async () => [] }, { list: async () => ({ data: [entry("work"), entry("personal")] }) }),
  })
  const plugin = await registered(runtime, undefined, { permission: () => undefined })
  try {
    const preview = (await plugin.invokeTool(
      "plan_image",
      { account: "work", model: "synthetic/atlas-1", prompt: "A lighthouse at dusk." },
      { codemode: true },
    )) as { readonly planId: string }
    await assert.rejects(
      () => plugin.invokeTool("commit_image", { planId: preview.planId }, { codemode: true }),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        assert.match(message, /^UNAVAILABLE: /)
        assert.match(message, /outcome could not be confirmed/)
        assert.match(message, /Do not retry automatically/)
        return true
      },
    )
    await assert.rejects(
      () => plugin.invokeTool("commit_image", { planId: preview.planId }, { codemode: true }),
      (error: unknown) => error instanceof Error && /^PLAN_USED: /.test(error.message),
    )
    assert.equal(runtime.fake.calls.length, 0, "no paid deterministic call reached the fake provider")
  } finally {
    await plugin.dispose()
  }
})

test("an ambiguous paid failure keeps the uncertain outcome, refuses a duplicate, and recovers by lookup", async () => {
  const runtime = runtimeFor()
  const paid = fixture.paid["work"]?.["generate-image"]
  const lookup = fixture.paid["work"]?.["get-generation"]
  assert.ok(paid !== undefined && lookup !== undefined)
  runtime.fake.accountAnswers.set("work:generate-image", { output: paid })
  runtime.fake.accountAnswers.set("work:get-generation", { output: lookup })
  runtime.fake.failures.set("work:generate-image", {
    afterDispatch: true,
    error: new Error("the request timed out after dispatch"),
  })
  const plugin = await registered(runtime, undefined, { permission: () => undefined })
  try {
    const preview = (await plugin.invokeTool(
      "plan_image",
      { account: "work", model: "synthetic/atlas-1", prompt: "A lighthouse at dusk." },
      { codemode: true },
    )) as { readonly planId: string }
    await assert.rejects(
      () => plugin.invokeTool("commit_image", { planId: preview.planId }, { codemode: true }),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        assert.match(message, /^UNAVAILABLE: /)
        assert.match(message, /outcome could not be confirmed/)
        assert.match(message, /Do not retry automatically/)
        assert.match(message, /Reconcile the outcome/)
        return true
      },
    )
    assert.equal(runtime.fake.calls.length, 1, "one dispatched attempt was recorded")
    assert.equal(runtime.fake.calls[0]?.tool, "generate-image")
    assert.equal(runtime.fake.calls[0]?.account, "work")

    await assert.rejects(
      () => plugin.invokeTool("commit_image", { planId: preview.planId }, { codemode: true }),
      (error: unknown) => error instanceof Error && /^PLAN_USED: /.test(error.message),
    )
    assert.equal(runtime.fake.calls.length, 1, "the ambiguous plan must not dispatch a duplicate")

    // Recovery is an explicit read of the provider's lookup, not an automatic retry of the paid call.
    const recovered = await runtime.tools.run(callFor("work"), "get-generation", { id: "gen-synthetic-image-1" })
    assert.deepEqual(recovered.output, lookup)
    assert.deepEqual(runtime.fake.calls.map((call) => call.tool), ["generate-image", "get-generation"])
    assert.equal(runtime.fake.calls.filter((call) => call.tool === "generate-image").length, 1)
  } finally {
    await plugin.dispose()
  }
})
