/**
 * Release probes on the packed plugin bytes: seven paid commits, planning and declining with zero provider side
 * effects, one approved submission with exact cost accounting, idempotent replay, dropped replies, a restart, and
 * over-budget or expired plans.
 *
 * The tarball is packed from this repository and extracted to a scratch directory. Each run loads the extracted
 * `dist/index.js` through its exported `Plugin.define` setup with a counted deterministic provider double at the
 * documented OpenCode tool boundary. No live provider, credential, network call or paid operation is used.
 */
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { after, test } from "node:test"
import { COUNTED_METHODS, CountedStandIn, countedScratch, microsOfCost, type CountedMethod } from "../support/counted-provider.ts"
import { registeredPacked, type PackedPlugin } from "../support/packed-plugin.ts"
import { PROBE_INPUTS } from "../support/replay-inputs.ts"

const root = fileURLToPath(new URL("../..", import.meta.url))
const worker = fileURLToPath(new URL("../support/replay-worker.mjs", import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), "openrouter-packed-release-"))

after(() => rmSync(scratch, { recursive: true, force: true }))

interface ProviderFixture {
  readonly version: number
  readonly provenance: string
  readonly paid: Readonly<Record<string, Readonly<Record<string, { readonly data?: Readonly<Record<string, unknown>>; readonly text?: string }>>>>
}
const fixture = JSON.parse(readFileSync(join(root, "fixtures", "beta", "fake-provider.json"), "utf8")) as ProviderFixture

function fixtureData(method: CountedMethod): Readonly<Record<string, unknown>> {
  return fixture.paid.work?.[method.tool]?.data ?? {}
}

function expectedCost(method: CountedMethod): number {
  return microsOfCost(fixtureData(method).total_cost)
}

function expectedID(method: CountedMethod, submission = 1): string {
  const base = String(fixtureData(method)[method.idKey])
  return base.endsWith("-1") ? `${base.slice(0, -2)}-${submission}` : base
}

let packedDirectory: string | undefined

function packed(): string {
  if (packedDirectory !== undefined) return packedDirectory
  const output = execFileSync("npm", ["pack", "--json", "--pack-destination", scratch], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })
  const reports = JSON.parse(output) as readonly { readonly filename: string; readonly files: readonly { readonly path: string }[] }[]
  const report = reports[0]
  assert.ok(report !== undefined)
  assert.ok(report.files.some((file) => file.path === "dist/index.js"))
  execFileSync("tar", ["-xzf", join(scratch, report.filename), "-C", scratch], { stdio: ["ignore", "pipe", "pipe"] })
  const directory = join(scratch, "package")
  assert.equal(existsSync(join(directory, "dist", "index.js")), true)
  assert.deepEqual(readFileSync(join(directory, "dist", "index.js")), readFileSync(join(root, "dist", "index.js")))
  symlinkSync(join(root, "node_modules"), join(scratch, "node_modules"), "dir")
  packedDirectory = directory
  return directory
}

async function refusalOf(action: () => Promise<unknown>): Promise<{ readonly code: string; readonly message: string }> {
  try {
    await action()
  } catch (error) {
    const carried = error as { readonly code?: unknown }
    return { code: String(carried.code ?? ""), message: error instanceof Error ? error.message : String(error) }
  }
  throw new Error("expected a refusal")
}

async function withPlugin<T>(
  standIn: CountedStandIn,
  run: (plugin: PackedPlugin) => Promise<T>,
  options: Parameters<typeof registeredPacked>[2] = {},
): Promise<T> {
  const plugin = await registeredPacked(packed(), standIn, options)
  try {
    return await run(plugin)
  } finally {
    await plugin.dispose()
  }
}

test("the packed release fixture is synthetic version 1 and the seven methods are listed", () => {
  assert.equal(fixture.version, 1)
  assert.equal(fixture.provenance, "synthetic")
  assert.equal(COUNTED_METHODS.length, 7)
})

test("the packed tarball loads on the supported 2.6.7 host, plans all seven and refuses denied commits", async () => {
  const { createHost } = await import("@we-the-rebel-alliance/plugin-contract/kit")
  const host = await createHost({
    directory: packed(),
    version: "2.6.7",
    pluginId: "openrouter",
    options: { accounts: { work: {}, personal: {} } },
    timeoutMs: 30_000,
  })
  try {
    assert.equal(host.refusal, undefined)
    assert.equal(host.failure, undefined)
    for (const method of COUNTED_METHODS) {
      const planned = await host.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      assert.equal(planned.ok, true, `${method.plan}: ${JSON.stringify(planned)}`)
      if (!planned.ok) continue
      const planId = String((planned.output as { readonly planId?: unknown }).planId)
      assert.match(planId, /^[A-Za-z0-9_-]{10,}$/)
      const denied = await host.call(method.commit, { planId }, { rules: [{ action: `openrouter.${method.commit}`, resource: "*", effect: "deny" }] })
      assert.equal(denied.ok, false, method.commit)
      if (!denied.ok) assert.equal(denied.code, "PERMISSION_DENIED", method.commit)
    }
    assert.deepEqual(host.providerRefusals, [], "the packed plugin must make no provider request while planning or denied")
  } finally {
    await host.close()
  }
})

test("all seven packed release commits plan and decline with zero provider requests, objects or charges", async () => {
  for (const method of COUNTED_METHODS) {
    const standIn = new CountedStandIn()
    const plugin = await registeredPacked(packed(), standIn, {
      permission: (assertion) => {
        if (assertion.action === `openrouter.${method.commit}`) throw new Error("the person declined this change")
      },
    })
    try {
      const preview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      assert.equal(preview.method, method.commit)
      assert.equal(typeof preview.planId, "string")
      assert.equal(standIn.totalRequests(), 0, `${method.plan} must make no provider request`)
      assert.equal(standIn.totalSubmissions(), 0)
      assert.equal(standIn.totalObjects(), 0)
      assert.equal(standIn.totalChargesMicros(), 0)

      const planId = String(preview.planId)
      const declined = await refusalOf(() => plugin.call(method.commit, { planId }))
      assert.equal(declined.code, "PERMISSION_DENIED", method.commit)
      assert.equal(standIn.totalRequests(), 0, `${method.commit} decline must make no provider request`)
      assert.equal(standIn.totalSubmissions(), 0)
      assert.equal(standIn.totalObjects(), 0)
      assert.equal(standIn.totalChargesMicros(), 0)
      assert.equal(standIn.fixtureVersion, 1)
      assert.equal(standIn.provenance, "synthetic")
    } finally {
      await plugin.dispose()
    }
  }
})

test("all seven packed release commits run once, replay the first answer and account exact provider microdollars", async () => {
  for (const method of COUNTED_METHODS) {
    const standIn = new CountedStandIn()
    await withPlugin(standIn, async (plugin) => {
      const preview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      assert.equal(standIn.totalRequests(), 0)
      const planId = String(preview.planId)
      const committed = await plugin.call(method.commit, { planId })
      const output = committed.output as Record<string, unknown>
      const expectedMicros = expectedCost(method)
      assert.equal(output.account, "work", method.tool)
      assert.equal(output.trust, "untrusted", method.tool)
      assert.equal(output[method.idKey], expectedID(method), method.tool)
      assert.deepEqual(output.usage, {
        status: "measured",
        currency: "USD",
        usd_micros: expectedMicros,
        source: `provider answer total_cost for ${method.tool}`,
        detail: "Provider-reported cost for this call; reconcile with get-generation, get-batch or get-video when available.",
      })
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 1,
        submissions: 1,
        chargesMicros: expectedMicros,
        objects: 1,
      })
      assert.equal(standIn.totalChargesMicros(), expectedMicros)

      const replayed = await plugin.call(method.commit, { planId })
      assert.deepEqual(replayed, committed, `${method.commit} replay must answer the recorded result`)
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 1,
        submissions: 1,
        chargesMicros: expectedMicros,
        objects: 1,
      })
    })
  }
})

test("all seven ambiguous dropped replies keep one submission and charge, refuse a replacement and recover by lookup", async () => {
  for (const method of COUNTED_METHODS) {
    const standIn = new CountedStandIn()
    await withPlugin(standIn, async (plugin) => {
      const preview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      const planId = String(preview.planId)
      const expectedMicros = expectedCost(method)
      standIn.dropReplies((_account, tool) => (tool === method.tool ? "throw" : undefined))
      const dropped = await refusalOf(() => plugin.call(method.commit, { planId }))
      assert.equal(dropped.code, "UNAVAILABLE", method.tool)
      assert.match(dropped.message, /uncertain|could not be confirmed/i, method.tool)
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 1,
        submissions: 1,
        chargesMicros: expectedMicros,
        objects: 1,
      })

      const duplicate = await refusalOf(() => plugin.call(method.commit, { planId }))
      assert.equal(duplicate.code, "PLAN_USED", method.commit)
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 1,
        submissions: 1,
        chargesMicros: expectedMicros,
        objects: 1,
      })

      standIn.dropReplies(undefined)
      const existing = standIn.objects("work", method.tool)[0]
      assert.ok(existing !== undefined)
      assert.equal(existing[method.idKey], expectedID(method))
      const recovered = standIn.run("work", method.lookup, method.lookupInput(existing))
      const recoveredOutput = recovered.output as { readonly data?: Record<string, unknown> }
      assert.deepEqual(recoveredOutput.data, existing, `${method.tool} lookup returns the existing object`)
      assert.equal(standIn.counts("work", method.tool).submissions, 1, "a lookup is a free read")

      const nextPreview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      const nextPlanId = String(nextPreview.planId)
      assert.notEqual(nextPlanId, planId)
      const fresh = await plugin.call(method.commit, { planId: nextPlanId })
      const freshOutput = fresh.output as Record<string, unknown>
      assert.equal(freshOutput[method.idKey], expectedID(method, 2))
      assert.notEqual(freshOutput[method.idKey], existing[method.idKey])
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 2,
        submissions: 2,
        chargesMicros: expectedMicros * 2,
        objects: 2,
      })
    })
  }
})

function runWorker(env: Readonly<Record<string, string>>): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [worker], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 60_000,
  })
}

for (const scenario of ["message", "batch"] as const) {
  const method = COUNTED_METHODS.find((entry) => entry.commit === `commit_${scenario}`)
  if (method === undefined) throw new Error(`no counted method for ${scenario}`)

  test(`a ${scenario} accepted then lost before restart keeps one submission, charge and existing id`, () => {
    const temp = countedScratch()
    try {
      const env = {
        PACK_DIR: packed(),
        XDG_DATA_HOME: join(temp.directory, "data"),
        STATE_PATH: join(temp.directory, "state.json"),
        PLAN_PATH: join(temp.directory, "plan.json"),
        RESULT_PATH: join(temp.directory, "result.json"),
        SCENARIO: scenario,
      }
      const first = runWorker({ ...env, PHASE: "accept-and-exit" })
      assert.equal(first.status, 73, `${first.stdout}\n${first.stderr}`)
      const acceptedState = JSON.parse(readFileSync(env.STATE_PATH, "utf8")) as {
        readonly submissions: Record<string, number>
        readonly chargesMicros: Record<string, number>
        readonly objects: Record<string, readonly Record<string, unknown>[]>
      }
      const key = `work:${method.tool}`
      assert.equal(acceptedState.submissions[key], 1)
      assert.equal(acceptedState.chargesMicros[key], expectedCost(method))
      assert.equal(acceptedState.objects[key]?.length, 1)
      assert.equal(existsSync(join(env.XDG_DATA_HOME, "opencode", "plugin-data", "openrouter", "execution.sqlite")), true)

      const second = runWorker({ ...env, PHASE: "replay-after-crash" })
      assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`)
      const result = JSON.parse(readFileSync(env.RESULT_PATH, "utf8")) as {
        readonly replayCode: string
        readonly replayMessage: string
        readonly existing: Record<string, unknown>
        readonly lookup: Record<string, unknown>
        readonly read: { readonly output: { readonly data: Record<string, unknown> } }
        readonly beforeNew: { readonly requests: number; readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
        readonly fresh: { readonly output: Record<string, unknown> }
        readonly afterNew: { readonly requests: number; readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
      }
      assert.equal(result.replayCode, "PLAN_USED")
      assert.match(result.replayMessage, /uncertain|do not retry/i)
      assert.equal(result.existing[method.idKey], expectedID(method))
      assert.deepEqual(result.lookup, result.existing)
      assert.deepEqual(result.read.output.data, result.existing)
      assert.equal(result.beforeNew.submissions, 1)
      assert.equal(result.beforeNew.chargesMicros, expectedCost(method))
      assert.equal(result.beforeNew.objects, 1)
      assert.equal(result.fresh.output[method.idKey], expectedID(method, 2))
      assert.notEqual(result.fresh.output[method.idKey], result.existing[method.idKey])
      assert.equal(result.afterNew.submissions, 2)
      assert.equal(result.afterNew.chargesMicros, expectedCost(method) * 2)
      assert.equal(result.afterNew.objects, 2)
    } finally {
      temp.cleanup()
    }
  })

  test(`a completed ${scenario} replays its existing result after a clean restart with one submission and charge`, () => {
    const temp = countedScratch()
    try {
      const env = {
        PACK_DIR: packed(),
        XDG_DATA_HOME: join(temp.directory, "data"),
        STATE_PATH: join(temp.directory, "state.json"),
        PLAN_PATH: join(temp.directory, "plan.json"),
        RESULT_PATH: join(temp.directory, "result.json"),
        SCENARIO: scenario,
      }
      const first = runWorker({ ...env, PHASE: "complete" })
      assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`)
      const second = runWorker({ ...env, PHASE: "replay-complete" })
      assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`)
      const result = JSON.parse(readFileSync(env.RESULT_PATH, "utf8")) as {
        readonly committed: Record<string, unknown>
        readonly replayed: Record<string, unknown>
        readonly before: { readonly requests: number; readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
        readonly after: { readonly requests: number; readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
      }
      assert.deepEqual(result.replayed, result.committed)
      assert.equal(result.before.submissions, 1)
      assert.equal(result.before.chargesMicros, expectedCost(method))
      assert.equal(result.before.objects, 1)
      assert.deepEqual(result.after, result.before)
      const committedOutput = result.committed.output as Record<string, unknown>
      assert.equal(committedOutput[method.idKey], expectedID(method))
    } finally {
      temp.cleanup()
    }
  })
}

test("a permission revoked after a packed release preview produces no billable call", async () => {
  const standIn = new CountedStandIn()
  let allowed = true
  const plugin = await registeredPacked(packed(), standIn, {
    permission: (assertion) => {
      if (assertion.action === "openrouter.commit_message" && !allowed) throw new Error("the person revoked the change")
    },
  })
  try {
    const preview = await plugin.call("plan_message", { account: "work", ...PROBE_INPUTS.plan_message })
    const planId = String(preview.planId)
    allowed = false
    const refused = await refusalOf(() => plugin.call("commit_message", { planId }))
    assert.equal(refused.code, "PERMISSION_DENIED")
    assert.equal(standIn.totalRequests(), 0)
    assert.equal(standIn.totalSubmissions(), 0)
    assert.equal(standIn.totalObjects(), 0)
    assert.equal(standIn.totalChargesMicros(), 0)
  } finally {
    await plugin.dispose()
  }
})

test("an over-budget or expired packed release plan produces no billable call", async () => {
  const over = new CountedStandIn()
  await withPlugin(over, async (plugin) => {
    const batch = await refusalOf(() =>
      plugin.call("plan_batch", {
        account: "work",
        endpoint: "/v1/chat/completions",
        model: "synthetic/atlas-1",
        requests: Array.from({ length: 40 }, (_, at) => ({
          custom_id: `r${at}`,
          body: { messages: [{ role: "user", content: "x".repeat(2_000) }], max_tokens: 1 },
        })),
      }),
    )
    assert.equal(batch.code, "INPUT_INVALID")
    assert.match(batch.message, /one plan holds/)
    const longAudio = await refusalOf(() =>
      plugin.call("plan_transcription", {
        account: "work",
        model: "synthetic/atlas-1",
        audio_base64: "A".repeat(44_001),
        format: "wav",
      }),
    )
    assert.equal(longAudio.code, "INPUT_INVALID")
    assert.match(longAudio.message, /44000/)
    assert.equal(over.totalRequests(), 0)
    assert.equal(over.totalSubmissions(), 0)
    assert.equal(over.totalObjects(), 0)
    assert.equal(over.totalChargesMicros(), 0)
  })

  const expired = new CountedStandIn()
  const realNow = Date.now
  let clock = 1_800_000_000_000
  Date.now = () => clock
  try {
    await withPlugin(expired, async (plugin) => {
      const preview = await plugin.call("plan_message", { account: "work", ...PROBE_INPUTS.plan_message })
      const planId = String(preview.planId)
      clock += 16 * 60 * 1_000
      const refusal = await refusalOf(() => plugin.call("commit_message", { planId }))
      assert.equal(refusal.code, "PLAN_INVALID")
      assert.match(refusal.message, /expired/i)
      assert.equal(expired.totalRequests(), 0)
      assert.equal(expired.totalSubmissions(), 0)
      assert.equal(expired.totalObjects(), 0)
      assert.equal(expired.totalChargesMicros(), 0)
    })
  } finally {
    Date.now = realNow
  }
})
