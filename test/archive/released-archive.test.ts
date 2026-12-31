/**
 * The separate, fail-closed recipe for the public v0.0.11 release archive.
 *
 * It is not part of the default paid-release suite: run it explicitly with the downloaded release tarball.
 *
 *   OPENROUTER_RELEASE_ARCHIVE=/path/to/we-the-rebel-alliance-openrouter-plugin-0.0.11.tgz \
 *     /tmp/opencode/sw1230/check --ports node --test test/archive/released-archive.test.ts
 *
 * The recipe refuses to run when the archive is absent or its SHA-256 differs from the pinned public v0.0.11
 * checksum. It extracts the archive to an isolated temporary directory and runs the same counted deterministic
 * provider probes against the extracted `package/dist/index.js`. No network, live provider, credential or paid
 * operation is used.
 */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { after, test } from "node:test"
import { COUNTED_METHODS, CountedStandIn, microsOfCost, type CountedMethod } from "../support/counted-provider.ts"
import { registeredPacked } from "../support/packed-plugin.ts"
import { PROBE_INPUTS } from "../support/replay-inputs.ts"

const root = fileURLToPath(new URL("../..", import.meta.url))
const worker = fileURLToPath(new URL("../support/replay-worker.mjs", import.meta.url))
const PINNED_ARCHIVE_SHA256 = "2264a2df3e8f7efba3ab8965d8113a51d21516be09be193c0b301744f2d17036"
const PINNED_ENTRY_SHA256 = "c5c56fd989f640b186eb9fdbac87fc20d254b16b959cf79760c62afc26cea567"
const archive = String(process.env.OPENROUTER_RELEASE_ARCHIVE ?? "").trim()
if (archive === "") {
  throw new Error("OPENROUTER_RELEASE_ARCHIVE is required: set it to the downloaded v0.0.11 release tarball. Next step: download the public release asset and run this recipe separately.")
}
if (!existsSync(archive)) throw new Error(`OPENROUTER_RELEASE_ARCHIVE does not exist: ${archive}`)
const archiveSHA256 = createHash("sha256").update(readFileSync(archive)).digest("hex")
if (archiveSHA256 !== PINNED_ARCHIVE_SHA256) {
  throw new Error(`the supplied archive is not the pinned v0.0.11 release: ${archiveSHA256}`)
}

const scratch = mkdtempSync(join(tmpdir(), "openrouter-released-archive-"))
after(() => rmSync(scratch, { recursive: true, force: true }))
execFileSync("tar", ["-xzf", archive, "-C", scratch], { stdio: ["ignore", "pipe", "pipe"] })
const packageDirectory = join(scratch, "package")
const entry = join(packageDirectory, "dist", "index.js")
assert.equal(existsSync(entry), true, "the v0.0.11 archive has no dist/index.js")
assert.equal(
  createHash("sha256").update(readFileSync(entry)).digest("hex"),
  PINNED_ENTRY_SHA256,
  "the extracted v0.0.11 dist/index.js differs from the pinned entry digest",
)
symlinkSync(join(root, "node_modules"), join(scratch, "node_modules"), "dir")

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

function filesUnder(directory: string): string[] {
  const found: string[] = []
  for (const name of readdirSync(directory)) {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) found.push(...filesUnder(path))
    else found.push(path)
  }
  return found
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

function runWorker(env: Readonly<Record<string, string>>): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [worker], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 60_000,
  })
}

test("the supplied archive is the pinned v0.0.11 release with the pinned entry bytes", () => {
  const pkg = JSON.parse(readFileSync(join(packageDirectory, "package.json"), "utf8")) as { readonly version: string; readonly name: string }
  assert.equal(pkg.name, "@we-the-rebel-alliance/openrouter-plugin")
  assert.equal(pkg.version, "0.0.11")
  assert.equal(filesUnder(packageDirectory).length, 13)
  assert.equal(archiveSHA256, PINNED_ARCHIVE_SHA256)
  assert.equal(fixture.version, 1)
  assert.equal(fixture.provenance, "synthetic")
})

test("all seven methods on the released v0.0.11 archive plan, decline, run once, replay and preserve dropped-reply uncertainty", async () => {
  for (const method of COUNTED_METHODS) {
    const declinedStandIn = new CountedStandIn()
    const declinedPlugin = await registeredPacked(packageDirectory, declinedStandIn, {
      permission: (assertion) => {
        if (assertion.action === `openrouter.${method.commit}`) throw new Error("the person declined this change")
      },
    })
    try {
      const preview = await declinedPlugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      assert.equal(preview.method, method.commit)
      const declined = await refusalOf(() => declinedPlugin.call(method.commit, { planId: String(preview.planId) }))
      assert.equal(declined.code, "PERMISSION_DENIED")
      assert.equal(declinedStandIn.totalRequests(), 0)
      assert.equal(declinedStandIn.totalSubmissions(), 0)
      assert.equal(declinedStandIn.totalObjects(), 0)
      assert.equal(declinedStandIn.totalChargesMicros(), 0)
    } finally {
      await declinedPlugin.dispose()
    }

    const standIn = new CountedStandIn()
    const plugin = await registeredPacked(packageDirectory, standIn, { permission: () => undefined })
    try {
      const expectedMicros = expectedCost(method)
      const preview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      const planId = String(preview.planId)
      const committed = await plugin.call(method.commit, { planId })
      const output = committed.output as Record<string, unknown>
      assert.equal(output[method.idKey], expectedID(method))
      assert.equal((output.usage as { readonly usd_micros?: unknown }).usd_micros, expectedMicros)
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 1,
        submissions: 1,
        chargesMicros: expectedMicros,
        objects: 1,
      })
      const replayed = await plugin.call(method.commit, { planId })
      assert.deepEqual(replayed, committed)
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 1,
        submissions: 1,
        chargesMicros: expectedMicros,
        objects: 1,
      })

      const next = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
      const nextPlanId = String(next.planId)
      standIn.dropReplies((_account, tool) => (tool === method.tool ? "throw" : undefined))
      const dropped = await refusalOf(() => plugin.call(method.commit, { planId: nextPlanId }))
      assert.equal(dropped.code, "UNAVAILABLE")
      assert.match(dropped.message, /uncertain|could not be confirmed/i)
      assert.doesNotMatch(dropped.message, new RegExp(expectedID(method, 2)))
      assert.equal((await refusalOf(() => plugin.call(method.commit, { planId: nextPlanId }))).code, "PLAN_USED")
      assert.deepEqual(standIn.counts("work", method.tool), {
        requests: 2,
        submissions: 2,
        chargesMicros: expectedMicros * 2,
        objects: 2,
      })
    } finally {
      await plugin.dispose()
    }
  }
})

for (const scenario of ["message", "batch"] as const) {
  const method = COUNTED_METHODS.find((entry) => entry.commit === `commit_${scenario}`)
  if (method === undefined) throw new Error(`no counted method for ${scenario}`)

  test(`a released ${scenario} preserves uncertainty across a lost-reply restart and replays a completed result cleanly`, () => {
    const temp = mkdtempSync(join(tmpdir(), `openrouter-released-${scenario}-`))
    try {
      const env = {
        PACK_DIR: packageDirectory,
        REPLAY_DATA_HOME: join(temp, "data"),
        STATE_PATH: join(temp, "state.json"),
        PLAN_PATH: join(temp, "plan.json"),
        RESULT_PATH: join(temp, "result.json"),
        SCENARIO: scenario,
      }
      const first = runWorker({ ...env, PHASE: "accept-and-exit" })
      assert.equal(first.status, 73, `${first.stdout}\n${first.stderr}`)
      const accepted = JSON.parse(readFileSync(env.STATE_PATH, "utf8")) as {
        readonly submissions: Record<string, number>
        readonly chargesMicros: Record<string, number>
        readonly objects: Record<string, readonly Record<string, unknown>[]>
      }
      const key = `work:${method.tool}`
      assert.equal(accepted.submissions[key], 1)
      assert.equal(accepted.chargesMicros[key], expectedCost(method))
      assert.equal(accepted.objects[key]?.[0]?.[method.idKey], expectedID(method), "the independently counted provider state keeps the accepted original id")
      const second = runWorker({ ...env, PHASE: "replay-after-crash" })
      assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`)
      const crashed = JSON.parse(readFileSync(env.RESULT_PATH, "utf8")) as {
        readonly replayCode: string
        readonly replayMessage: string
        readonly beforeNew: { readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
        readonly fresh: { readonly output: Record<string, unknown> }
        readonly afterNew: { readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
        readonly state: { readonly objects: Record<string, readonly Record<string, unknown>[]> }
      }
      assert.equal(crashed.replayCode, "PLAN_USED")
      assert.match(crashed.replayMessage, /uncertain|do not retry/i)
      assert.equal(crashed.beforeNew.submissions, 1)
      assert.equal(crashed.beforeNew.chargesMicros, expectedCost(method))
      assert.equal(crashed.beforeNew.objects, 1)
      assert.equal(crashed.fresh.output[method.idKey], expectedID(method, 2))
      assert.notEqual(crashed.fresh.output[method.idKey], expectedID(method))
      assert.equal(crashed.state.objects[key]?.[0]?.[method.idKey], expectedID(method), "the original accepted object remains persisted after restart")
      assert.equal(crashed.afterNew.submissions, 2)
      assert.equal(crashed.afterNew.chargesMicros, expectedCost(method) * 2)
      assert.equal(crashed.afterNew.objects, 2)

      const clean = mkdtempSync(join(tmpdir(), `openrouter-released-clean-${scenario}-`))
      try {
        const cleanEnv = {
          PACK_DIR: packageDirectory,
          REPLAY_DATA_HOME: join(clean, "data"),
          STATE_PATH: join(clean, "state.json"),
          PLAN_PATH: join(clean, "plan.json"),
          RESULT_PATH: join(clean, "result.json"),
          SCENARIO: scenario,
        }
        assert.equal(runWorker({ ...cleanEnv, PHASE: "complete" }).status, 0)
        assert.equal(runWorker({ ...cleanEnv, PHASE: "replay-complete" }).status, 0)
        const replayed = JSON.parse(readFileSync(cleanEnv.RESULT_PATH, "utf8")) as {
          readonly committed: { readonly output: Record<string, unknown> }
          readonly replayed: { readonly output: Record<string, unknown> }
          readonly before: { readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
          readonly after: { readonly submissions: number; readonly chargesMicros: number; readonly objects: number }
        }
        assert.deepEqual(replayed.replayed, replayed.committed)
        assert.equal(replayed.committed.output[method.idKey], expectedID(method))
        assert.equal(replayed.replayed.output[method.idKey], expectedID(method), "a completed plan replay returns the caller-visible existing id")
        assert.equal(replayed.before.submissions, 1)
        assert.equal(replayed.before.chargesMicros, expectedCost(method))
        assert.equal(replayed.before.objects, 1)
        assert.deepEqual(replayed.after, replayed.before)
      } finally {
        rmSync(clean, { recursive: true, force: true })
      }
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
}

test("the released v0.0.11 archive loads on the supported 2.6.7 host, plans all seven and refuses denied commits", async () => {
  const { createHost } = await import("@we-the-rebel-alliance/plugin-contract/kit")
  const host = await createHost({
    directory: packageDirectory,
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
      const denied = await host.call(method.commit, { planId }, { rules: [{ action: `openrouter.${method.commit}`, resource: "*", effect: "deny" }] })
      assert.equal(denied.ok, false, method.commit)
      if (!denied.ok) assert.equal(denied.code, "PERMISSION_DENIED", method.commit)
    }
    assert.deepEqual(host.providerRefusals, [])
  } finally {
    await host.close()
  }
})
