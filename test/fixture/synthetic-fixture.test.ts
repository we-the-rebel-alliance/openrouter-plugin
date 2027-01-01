/**
 * Programmatic OpenRouter synthetic fixture, adapter and conformance evidence.
 *
 * These tests validate the public `createFixture` fixture, drive its adapter for all 31 OpenRouter MCP tools and all
 * seven action pairs, prove strict refusal of malformed calls without side effects, and run the packed plugin through
 * the faithful public registration harness for approval, decline, replay and restart. The focused adapter tests are
 * local evidence; they do not claim the pinned generic `runConformance` worker proved the MCP provider callbacks.
 */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { after, test } from "node:test"
import { toolAction } from "@we-the-rebel-alliance/plugin-contract/access"
import {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticEffectInput,
  type SyntheticExpectedEffect,
  type SyntheticProviderContext
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { createMcpActionAllowance } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../../src/manifest.ts"
import { MCP_ROUTES } from "../../src/mcp-routes.ts"
import { createMcpProvider, serverName } from "../../src/provider/mcp.ts"
import { createProvider, type ToolExecutor } from "../../src/provider/tools.ts"
import {
  OPENROUTER_FIXTURE_ALIASES,
  OPENROUTER_FIXTURE_CREDENTIALS,
  OPENROUTER_FIXTURE_INPUTS,
  OPENROUTER_MCP_TOOLS,
  OPENROUTER_RAW_ARGUMENTS,
  callOpenRouterMcp,
  createFixture,
  createOpenRouterFixtureState,
  openRouterAnswerAsk,
  openRouterSyntheticFixture,
  type OpenRouterFixtureMcpStatus,
  type OpenRouterFixtureSpec
} from "../conformance/synthetic-fixture.ts"
import { entry, runtimeFor } from "../support/handlers.ts"
import { registeredPacked, type PackedToolRunner } from "../support/packed-plugin.ts"
import { registered } from "../support/register.ts"

const root = fileURLToPath(new URL("../..", import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), "openrouter-synthetic-fixture-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

const MUTATING_TOOLS = manifest.actions.map((action) => manifest.methods[action.commit]?.operations?.[0]).filter((tool): tool is string => typeof tool === "string")
const RAW_MCP_TOOLS = Object.keys(manifest.methods)
  .filter((method) => method.startsWith("mcp:") && method !== "mcp:*")
  .map((method) => method.slice("mcp:".length))
const MUTATING_RAW_TOOLS = manifest.methods
  ? Object.entries(manifest.methods)
      .filter(([method, item]) => method.startsWith("mcp:") && method !== "mcp:*" && item.class !== "read")
      .map(([method]) => method.slice("mcp:".length))
      .sort()
  : []
const READ_RAW_TOOLS = RAW_MCP_TOOLS.filter((tool) => !MUTATING_RAW_TOOLS.includes(tool))

interface MutationCase {
  readonly label: string
  readonly expectedKey: string
  readonly tool: string
  readonly args: Record<string, unknown>
}

const MUTATION_CASES: readonly MutationCase[] = [
  ...manifest.actions.map((action) => {
    const tool = MUTATING_TOOLS[manifest.actions.indexOf(action)]
    if (tool === undefined) throw new Error(`no tool for ${action.id}`)
    return {
      label: action.id,
      expectedKey: action.commit,
      tool,
      args: structuredClone(openRouterSyntheticFixture.inputs[action.preview]) as Record<string, unknown>
    }
  }),
  ...MUTATING_RAW_TOOLS.map((tool) => ({
    label: `mcp:${tool}`,
    expectedKey: `mcp:${tool}`,
    tool,
    args: structuredClone(OPENROUTER_RAW_ARGUMENTS[tool] ?? {})
  }))
]

const EXPECTED_RESULTS: Readonly<Record<string, Record<string, unknown>>> = {
  commit_image: { data: { id: "gen-synthetic-image-1", generation_id: "gen-synthetic-image-1", total_cost: "0.040000" } },
  "mcp:generate-image": { data: { id: "gen-synthetic-image-1", generation_id: "gen-synthetic-image-1", total_cost: "0.040000" } },
  commit_speech: { data: { id: "gen-synthetic-speech-1", generation_id: "gen-synthetic-speech-1", total_cost: "0.021000" } },
  "mcp:generate-speech": { data: { id: "gen-synthetic-speech-1", generation_id: "gen-synthetic-speech-1", total_cost: "0.021000" } },
  commit_video: {
    data: { job_id: "job-synthetic-video-1", generation_id: "gen-synthetic-video-1", status: "pending", total_cost: "0.350000" }
  },
  "mcp:generate-video": {
    data: { job_id: "job-synthetic-video-1", generation_id: "gen-synthetic-video-1", status: "pending", total_cost: "0.350000" }
  },
  commit_transcription: {
    data: { id: "gen-synthetic-transcription-1", generation_id: "gen-synthetic-transcription-1", text: "A short synthetic transcript.", total_cost: "0.006000" }
  },
  "mcp:transcribe-audio": {
    data: { id: "gen-synthetic-transcription-1", generation_id: "gen-synthetic-transcription-1", text: "A short synthetic transcript.", total_cost: "0.006000" }
  },
  commit_message: { text: "Synthetic reply.", data: { id: "gen-synthetic-message-1", generation_id: "gen-synthetic-message-1", total_cost: "0.000750" } },
  "mcp:send-message": { text: "Synthetic reply.", data: { id: "gen-synthetic-message-1", generation_id: "gen-synthetic-message-1", total_cost: "0.000750" } },
  commit_batch: {
    data: { id: "batch-synthetic-1", batch_id: "batch-synthetic-1", status: "validating", total_cost: "0.012000" }
  },
  "mcp:send-batch": {
    data: { id: "batch-synthetic-1", batch_id: "batch-synthetic-1", status: "validating", total_cost: "0.012000" }
  },
  commit_decision: {
    data: { id: "gen-synthetic-decision-1", generation_id: "gen-synthetic-decision-1", answers: { ship: true }, total_cost: "0.009000" }
  },
  "mcp:send-decision": {
    data: { id: "gen-synthetic-decision-1", generation_id: "gen-synthetic-decision-1", answers: { raw: true }, total_cost: "0.009000" }
  },
  "mcp:send-feedback": {
    data: { id: "feedback-synthetic-1", generation_id: "gen-synthetic-seed-work", status: "received" }
  }
}

const COST_MICROS: Readonly<Record<string, number>> = {
  "generate-image": 40000,
  "generate-speech": 21000,
  "generate-video": 350000,
  "transcribe-audio": 6000,
  "send-message": 750,
  "send-batch": 12000,
  "send-decision": 9000
}

const EXPECTED_PLUGIN_OUTPUT: Readonly<Record<string, Record<string, unknown>>> = {
  commit_image: {
    account: "work",
    model: "synthetic/atlas-1",
    id: "gen-synthetic-image-1",
    generation_id: "gen-synthetic-image-1",
    trust: "untrusted"
  },
  commit_speech: {
    account: "work",
    model: "synthetic/tide-speech",
    id: "gen-synthetic-speech-1",
    generation_id: "gen-synthetic-speech-1",
    trust: "untrusted"
  },
  commit_video: {
    account: "work",
    model: "synthetic/atlas-1",
    job_id: "job-synthetic-video-1",
    generation_id: "gen-synthetic-video-1",
    status: "pending",
    trust: "untrusted"
  },
  commit_transcription: {
    account: "work",
    model: "synthetic/atlas-1",
    id: "gen-synthetic-transcription-1",
    generation_id: "gen-synthetic-transcription-1",
    text: "A short synthetic transcript.",
    trust: "untrusted"
  },
  commit_message: {
    account: "work",
    model: "synthetic/atlas-1",
    id: "gen-synthetic-message-1",
    generation_id: "gen-synthetic-message-1",
    text: "Synthetic reply.",
    trust: "untrusted"
  },
  commit_batch: {
    account: "work",
    model: "synthetic/atlas-1",
    id: "batch-synthetic-1",
    batch_id: "batch-synthetic-1",
    status: "validating",
    trust: "untrusted"
  },
  commit_decision: {
    account: "work",
    model: "synthetic/atlas-1",
    id: "gen-synthetic-decision-1",
    generation_id: "gen-synthetic-decision-1",
    text: JSON.stringify({ ship: true }),
    trust: "untrusted"
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])])
  )
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right))
}

function mismatchOf(actual: unknown, expected: unknown, label: string): string | undefined {
  return sameJson(actual, expected) ? undefined : `${label}: observed ${JSON.stringify(actual)} expected ${JSON.stringify(expected)}`
}

function assertMatch(actual: unknown, expected: unknown, label: string): void {
  const problem = mismatchOf(actual, expected, label)
  assert.equal(problem, undefined, problem)
}

function atPath(rootValue: unknown, path: readonly string[]): { readonly present: boolean; readonly value: unknown } {
  let current: unknown = rootValue
  for (const segment of path) {
    if (!isRecord(current) || !Object.hasOwn(current, segment)) return { present: false, value: undefined }
    current = current[segment]
  }
  return { present: true, value: current }
}

function withoutPath(value: unknown, path: readonly string[]): unknown {
  if (path.length === 0) return null
  if (!isRecord(value)) return value
  const head = path[0]
  if (head === undefined || !Object.hasOwn(value, head)) return value
  const rest = path.slice(1)
  if (rest.length === 0) {
    const copy = { ...value }
    delete copy[head]
    return copy
  }
  return { ...value, [head]: withoutPath(value[head], rest) }
}

function effectProblems(
  observed: readonly SyntheticEffectInput[],
  before: unknown,
  after: unknown,
  expected: SyntheticExpectedEffect | undefined
): string[] {
  const problems: string[] = []
  if (expected === undefined) return ["no expected effect"]
  if (observed.length !== 1) problems.push(`recorded ${observed.length} provider effects, not exactly one`)
  const effect = observed[0]
  if (effect !== undefined) {
    if (effect.operation !== expected.operation) problems.push(`operation ${JSON.stringify(effect.operation)} != ${JSON.stringify(expected.operation)}`)
    if (effect.account !== expected.account) problems.push(`account ${JSON.stringify(effect.account)} != ${JSON.stringify(expected.account)}`)
    if (effect.target !== expected.target) problems.push(`target ${JSON.stringify(effect.target)} != ${JSON.stringify(expected.target)}`)
  }
  if (sameJson(before, after)) problems.push("left the independent synthetic provider state unchanged")
  const path = expected.state.path
  if (!sameJson(withoutPath(before, path), withoutPath(after, path))) {
    problems.push(`changed provider state outside the declared target path ${JSON.stringify(path)}`)
  }
  const beforeAt = atPath(before, path)
  const afterAt = atPath(after, path)
  const hasBefore = Object.hasOwn(expected.state, "before")
  const hasAfter = Object.hasOwn(expected.state, "after")
  if (hasBefore && (!beforeAt.present || !sameJson(beforeAt.value, expected.state.before))) {
    problems.push(`before state at ${JSON.stringify(path)} differs`)
  }
  if (!hasBefore && beforeAt.present) problems.push(`before state at ${JSON.stringify(path)} must be absent`)
  if (hasAfter && (!afterAt.present || !sameJson(afterAt.value, expected.state.after))) {
    problems.push(`after state at ${JSON.stringify(path)} differs`)
  }
  if (!hasAfter && afterAt.present) problems.push(`after state at ${JSON.stringify(path)} must be absent`)
  return problems
}

function attemptProblems(observed: number, expected: number): string | undefined {
  return observed === expected ? undefined : `attempts ${observed} != ${expected}`
}

async function refusalOf(action: () => Promise<unknown>): Promise<{ readonly code: string; readonly message: string }> {
  try {
    await action()
  } catch (error) {
    const carried = error as { readonly code?: unknown; readonly data?: { readonly code?: unknown } }
    return {
      code: String(carried.data?.code ?? carried.code ?? ""),
      message: error instanceof Error ? error.message : String(error)
    }
  }
  assert.fail("expected a refusal")
}

interface AdapterAttempt {
  readonly ok: boolean
  readonly attempts: number
  readonly effects: readonly SyntheticEffectInput[]
  readonly state: Record<string, unknown>
  readonly output?: unknown
  readonly error?: string
}

function attemptAdapter(
  tool: string,
  args: Record<string, unknown>,
  options: {
    readonly state?: Record<string, unknown>
    readonly account?: string | undefined
    readonly callAccount?: string | undefined
    readonly contextAccount?: string | undefined
    readonly server?: string | undefined
    readonly rawArguments?: unknown
  } = {}
): AdapterAttempt {
  const state = options.state ?? createOpenRouterFixtureState()
  const account = Object.hasOwn(options, "account") ? options.account : "work"
  const callAccount = Object.hasOwn(options, "callAccount") ? options.callAccount : account
  const contextAccount = Object.hasOwn(options, "contextAccount") ? options.contextAccount : account
  const server = Object.hasOwn(options, "server") ? options.server : callAccount === undefined ? "openrouter" : callAccount === "work" || callAccount === "personal" ? serverName(callAccount) : "openrouter-foreign"
  const effects: SyntheticEffectInput[] = []
  const context: SyntheticProviderContext = {
    state,
    ...(contextAccount === undefined ? {} : { account: contextAccount }),
    credentials: { ...OPENROUTER_FIXTURE_CREDENTIALS },
    recordEffect(effect) {
      effects.push(effect)
    }
  }
  const attempts = 1
  try {
    const output = callOpenRouterMcp(
      {
        server: server ?? "openrouter",
        ...(callAccount === undefined ? {} : { account: callAccount }),
        tool,
        arguments: structuredClone(Object.hasOwn(options, "rawArguments") ? options.rawArguments : args) as Record<string, unknown>
      },
      context
    )
    return { ok: true, attempts, effects, state, output }
  } catch (error) {
    return { ok: false, attempts, effects, state, error: error instanceof Error ? error.message : String(error) }
  }
}

/** A provider double over the fixture adapter, with a persistent state file for restart proofs. */
class FixtureProviderDouble implements PackedToolRunner {
  state: Record<string, unknown>
  readonly attempts: { readonly account: string; readonly server: string; readonly tool: string; readonly arguments: Record<string, unknown>; ok: boolean; effectCount: number; error?: string }[] = []
  readonly effects: SyntheticEffectInput[] = []
  private readonly statePath: string | undefined

  constructor(options: { readonly statePath?: string; readonly initialState?: Record<string, unknown> } = {}) {
    this.statePath = options.statePath
    if (options.statePath !== undefined && existsSync(options.statePath)) {
      this.state = JSON.parse(readFileSync(options.statePath, "utf8")) as Record<string, unknown>
    } else {
      this.state = options.initialState === undefined ? createOpenRouterFixtureState() : structuredClone(options.initialState)
      this.persist()
    }
  }

  private persist(): void {
    if (this.statePath !== undefined) writeFileSync(this.statePath, `${JSON.stringify(this.state, null, 2)}\n`)
  }

  snapshot(): Record<string, unknown> {
    return structuredClone(this.state)
  }

  run(account: string, tool: string, input: Readonly<Record<string, unknown>>): { readonly output?: unknown } {
    const server = serverName(account)
    const args = structuredClone(input) as Record<string, unknown>
    const attempt = { account, server, tool, arguments: args, ok: false, effectCount: 0 } as {
      readonly account: string
      readonly server: string
      readonly tool: string
      readonly arguments: Record<string, unknown>
      ok: boolean
      effectCount: number
      error?: string
    }
    this.attempts.push(attempt)
    const effectsBefore = this.effects.length
    const context: SyntheticProviderContext = {
      state: this.state,
      account,
      credentials: { ...OPENROUTER_FIXTURE_CREDENTIALS },
      recordEffect: (effect) => {
        this.effects.push(effect)
        attempt.effectCount += 1
      }
    }
    try {
      const output = callOpenRouterMcp({ server, account, tool, arguments: args }, context)
      attempt.ok = true
      this.persist()
      return { output }
    } catch (error) {
      attempt.error = error instanceof Error ? error.message : String(error)
      this.effects.splice(effectsBefore)
      this.persist()
      throw error
    }
  }
}

function fixtureExecutors(double: FixtureProviderDouble): readonly ToolExecutor[] {
  return OPENROUTER_FIXTURE_ALIASES.flatMap((alias) =>
    RAW_MCP_TOOLS.map((tool) => ({
      id: `${serverName(alias)}_${tool}`,
      async execute(input: unknown) {
        return double.run(alias, tool, (input ?? {}) as Readonly<Record<string, unknown>>)
      }
    }))
  )
}

function fixtureRuntime(double: FixtureProviderDouble) {
  const base = runtimeFor()
  const aliases = [...OPENROUTER_FIXTURE_ALIASES]
  const allowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases, manifest, routes: MCP_ROUTES })
  const entries = [entry("work"), entry("personal")]
  const mcpList = { list: async () => ({ data: entries }) }
  const toolList = { list: async () => fixtureExecutors(double) }
  const runtime = {
    ...base,
    accounts: base.accounts,
    provider: createMcpProvider(mcpList),
    tools: createProvider(toolList, mcpList, allowance)
  }
  return { runtime, allowance }
}

let packedDirectory: string | undefined
let packedSha256 = ""

function packed(): string {
  if (packedDirectory !== undefined) return packedDirectory
  const output = execFileSync("npm", ["pack", "--json", "--pack-destination", scratch], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  })
  const reports = JSON.parse(output) as readonly { readonly filename: string; readonly files: readonly { readonly path: string }[] }[]
  const report = reports[0]
  assert.ok(report !== undefined)
  assert.ok(report.files.some((file) => file.path === "dist/index.js"))
  execFileSync("tar", ["-xzf", join(scratch, report.filename), "-C", scratch], { stdio: ["ignore", "pipe", "pipe"] })
  const directory = join(scratch, "package")
  const committed = readFileSync(join(root, "dist", "index.js"))
  const packedBytes = readFileSync(join(directory, "dist", "index.js"))
  assert.deepEqual(packedBytes, committed, "the packed dist/index.js bytes must match the committed bundle")
  packedSha256 = createHash("sha256").update(packedBytes).digest("hex")
  assert.match(packedSha256, /^[0-9a-f]{64}$/)
  symlinkSync(join(root, "node_modules"), join(scratch, "node_modules"), "dir")
  packedDirectory = directory
  return directory
}

test("the public factory builds a trusted fixture with complete inputs, effects, tools and two synthetic profiles", () => {
  const fixture = openRouterSyntheticFixture
  assert.equal(isTrustedSyntheticFixture(fixture), true)
  assert.equal(isTrustedSyntheticFixture({ ...fixture }), false)
  assert.equal(fixture.plugin, "openrouter")
  assert.deepEqual(fixture.accounts.map((account) => account.alias), ["work", "personal"])
  for (const account of fixture.accounts) {
    assert.match(String(account.credential ?? ""), /^synthetic-/)
    assert.ok(isRecord(account.profile) && Object.keys(account.profile).length > 0, `${account.alias} has a synthetic profile`)
  }
  assert.deepEqual(OPENROUTER_MCP_TOOLS.map((tool) => tool.name).sort(), [...RAW_MCP_TOOLS].sort())
  assert.deepEqual(
    OPENROUTER_MCP_TOOLS.filter((tool) => tool.mutating === true)
      .map((tool) => tool.name)
      .sort(),
    MUTATING_RAW_TOOLS
  )
  assert.equal(MUTATING_RAW_TOOLS.length, 8)
  assert.equal(RAW_MCP_TOOLS.length, 31)
  for (const tool of OPENROUTER_MCP_TOOLS) assert.ok(isRecord(tool.arguments), `${tool.name} has positive arguments`)

  const effectKeys = Object.keys(fixture.expectedEffects).sort()
  assert.deepEqual(
    effectKeys,
    [...manifest.actions.map((action) => action.commit), ...MUTATING_RAW_TOOLS.map((tool) => `mcp:${tool}`)].sort()
  )
  assert.equal(effectKeys.length, 15)
  for (const action of manifest.actions) {
    assert.ok(isRecord(fixture.inputs[action.preview]), `${action.preview} input`)
    const effect = fixture.expectedEffects[action.commit]
    assert.ok(effect !== undefined, action.commit)
    assert.equal(effect.account, "work")
    assert.equal(effect.operation, `openrouter.${MUTATING_TOOLS[manifest.actions.indexOf(action)]}`)
    assert.ok(effect.target.length > 0)
    assert.deepEqual(effect.state.path, ["accounts", "work"])
    assert.notEqual(effect.state.before, effect.state.after)
    assert.ok(JSON.stringify(effect.state.after).includes(effect.target), `${action.commit} target names its state transition`)
  }
  for (const tool of MUTATING_RAW_TOOLS) {
    const effect = fixture.expectedEffects[`mcp:${tool}`]
    assert.ok(effect !== undefined, tool)
    assert.equal(effect.account, "work")
    assert.equal(effect.operation, `openrouter.${tool}`)
    assert.ok(JSON.stringify(effect.state.after).includes(effect.target), `mcp:${tool} target names its state transition`)
  }
  assert.deepEqual(
    Object.keys(fixture.inputs).sort(),
    [
      "status",
      "accounts_list",
      "probe",
      "credits",
      "models",
      "providers",
      "keys",
      "presets",
      "batches",
      ...manifest.actions.map((action) => action.preview),
      ...RAW_MCP_TOOLS.map((tool) => `mcp:${tool}`)
    ].sort()
  )
  for (const [method, input] of Object.entries(fixture.inputs)) {
    assert.equal(Object.hasOwn(input, "account"), false, `${method} input leaves account selection to the register`)
  }
  for (const [tool, args] of Object.entries(OPENROUTER_RAW_ARGUMENTS)) {
    assert.deepEqual(fixture.inputs[`mcp:${tool}`], args, `mcp:${tool} input matches its mock arguments`)
    assert.deepEqual(OPENROUTER_MCP_TOOLS.find((entry) => entry.name === tool)?.arguments, args)
  }
  assert.equal(Object.hasOwn(fixture.inputs, "plan_image"), true)
  assert.deepEqual(fixture.inputs["credits"], { source: "credits" })
  assert.equal(openRouterAnswerAsk({ action: "openrouter.commit_image", resources: ["work:generate-image"], probe: "refusal" }), "deny")
  for (const probe of ["normal", "approval", "repeat", "uncertain"] as const) {
    assert.equal(openRouterAnswerAsk({ action: "openrouter.commit_image", resources: ["work:generate-image"], probe }), "approve")
  }
  const first = createOpenRouterFixtureState()
  const second = createOpenRouterFixtureState()
  assert.notEqual(first, second)
  assert.deepEqual(first, second)
  const work = atPath(first, ["accounts", "work"]).value as Record<string, unknown>
  work["total_usage"] = 999
  assert.notEqual((atPath(fixture.state, ["accounts", "work"]).value as Record<string, unknown>)["total_usage"], 999)
  assert.equal(Object.isFrozen(fixture.state), true)
  assert.equal(OPENROUTER_FIXTURE_INPUTS["plan_image"]?.["model"], "synthetic/atlas-1")
})

test("createFixture forwards the caller's public factory and opts into newer kit controls without widening pinned use", () => {
  const captured: OpenRouterFixtureSpec[] = []
  const fixture = createFixture(
    (spec) => {
      captured.push(spec as OpenRouterFixtureSpec)
      return syntheticProviderFixture(spec)
    },
    {
      mcpStatus: {
        "openrouter-work": { status: "connected" },
        "openrouter-personal": { status: "needs_auth", error: "Synthetic sign-in required." }
      },
      options: { oauth: { redirectUri: "http://127.0.0.1:53682/callback" } }
    }
  )
  assert.equal(captured.length, 1)
  const spec = captured[0]
  assert.ok(spec !== undefined)
  assert.deepEqual(spec.mcpStatus, {
    "openrouter-work": { status: "connected" },
    "openrouter-personal": { status: "needs_auth", error: "Synthetic sign-in required." }
  })
  assert.deepEqual(spec.options, { oauth: { redirectUri: "http://127.0.0.1:53682/callback" } })
  assert.equal(isTrustedSyntheticFixture(fixture), true)
  assert.deepEqual(fixture.inputs, openRouterSyntheticFixture.inputs)
  assert.deepEqual(fixture.expectedEffects, openRouterSyntheticFixture.expectedEffects)
  assert.deepEqual(fixture.state, openRouterSyntheticFixture.state)

  const defaultCapture: OpenRouterFixtureSpec[] = []
  createFixture((value) => {
    defaultCapture.push(value as OpenRouterFixtureSpec)
    return syntheticProviderFixture(value)
  })
  assert.equal(Object.hasOwn(defaultCapture[0] ?? {}, "mcpStatus"), false)
  assert.equal(Object.hasOwn(defaultCapture[0] ?? {}, "options"), false)
  const statuses: Record<string, OpenRouterFixtureMcpStatus> = { "openrouter-work": { status: "failed", error: "Synthetic failure." } }
  const statusFixture = createFixture(syntheticProviderFixture, { mcpStatus: statuses })
  assert.equal(isTrustedSyntheticFixture(statusFixture), true)
})

test("the fixture adapter drives every action commit and every mutating raw MCP method with exact independent effects and results", () => {
  for (const caseItem of MUTATION_CASES) {
    const state = createOpenRouterFixtureState()
    const before = structuredClone(state)
    const personalBefore = atPath(before, ["accounts", "personal"]).value
    const result = attemptAdapter(caseItem.tool, caseItem.args, { state })
    assert.equal(result.ok, true, `${caseItem.label}: ${result.error ?? ""}`)
    assert.equal(attemptProblems(result.attempts, 1), undefined, caseItem.label)
    assert.equal(result.effects.length, 1, `${caseItem.label} records one effect`)
    const expected = openRouterSyntheticFixture.expectedEffects[caseItem.expectedKey]
    assert.deepEqual(effectProblems(result.effects, before, state, expected), [], caseItem.label)
    assertMatch(result.output, EXPECTED_RESULTS[caseItem.expectedKey], `${caseItem.label} result`)
    assertMatch(atPath(state, ["accounts", "personal"]).value, personalBefore, `${caseItem.label} sibling isolation`)
    const observedEffect = result.effects[0]
    assert.deepEqual((observedEffect?.detail as { readonly arguments?: unknown } | undefined)?.arguments, caseItem.args, `${caseItem.label} preserves caller arguments`)
    const account = atPath(state, ["accounts", "work"]).value as Record<string, unknown>
    const records = [...(account["generations"] as Record<string, unknown>[]), ...(account["videos"] as Record<string, unknown>[]), ...(account["batches"] as Record<string, unknown>[]), ...(account["feedback"] as Record<string, unknown>[])]
    const created = records.find((record) => record["tool"] === caseItem.tool)
    assert.deepEqual(created?.["request"], caseItem.args, `${caseItem.label} stores caller values`)
  }
})

test("the fixture adapter drives every read MCP tool without effects or state changes on both aliases", () => {
  for (const tool of READ_RAW_TOOLS) {
    for (const alias of OPENROUTER_FIXTURE_ALIASES) {
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const args = structuredClone(OPENROUTER_RAW_ARGUMENTS[tool] ?? {}) as Record<string, unknown>
      const result = attemptAdapter(tool, args, { state, account: alias })
      assert.equal(result.ok, true, `${alias} ${tool}: ${result.error ?? ""}`)
      assert.equal(attemptProblems(result.attempts, 1), undefined, `${alias} ${tool}`)
      assert.deepEqual(result.effects, [], `${alias} ${tool} records no effect`)
      assertMatch(state, before, `${alias} ${tool} leaves state unchanged`)
      assert.ok(isRecord(result.output), `${alias} ${tool} returns an object`)
      if (tool === "get-credits") {
        assert.deepEqual((result.output as { readonly data?: unknown }).data, {
          total_credits: alias === "work" ? 20 : 5,
          total_usage: alias === "work" ? 7.5 : 1.25
        })
      }
      if (tool === "get-current-key") {
        assert.equal((result.output as { readonly data?: { readonly label?: unknown } }).data?.label, `synthetic ${alias} key`)
      }
    }
  }
  const state = createOpenRouterFixtureState()
  const before = structuredClone(state)
  let attempts = 0
  for (const tool of READ_RAW_TOOLS) {
    const result = attemptAdapter(tool, structuredClone(OPENROUTER_RAW_ARGUMENTS[tool] ?? {}), { state, account: "work" })
    assert.equal(result.ok, true, `${tool}: ${result.error ?? ""}`)
    attempts += result.attempts
  }
  assert.equal(attempts, READ_RAW_TOOLS.length)
  assertMatch(state, before, "all read calls leave state unchanged")
})

test("the fixture adapter rejects malformed calls, foreign servers, wrong accounts and extra arguments, counting every attempt", () => {
  for (const caseItem of MUTATION_CASES) {
    const state = createOpenRouterFixtureState()
    const before = structuredClone(state)
    const extra = attemptAdapter(caseItem.tool, caseItem.args, {
      state,
      rawArguments: { ...caseItem.args, __undeclared_argument: "sentinel" }
    })
    assert.equal(extra.ok, false, `${caseItem.label} extra argument`)
    assert.match(extra.error ?? "", /not a declared argument/, caseItem.label)
    assert.equal(attemptProblems(extra.attempts, 1), undefined, `${caseItem.label} extra attempt count`)
    assert.deepEqual(extra.effects, [], `${caseItem.label} extra argument effect`)
    assertMatch(state, before, `${caseItem.label} extra argument state`)

    const foreignState = createOpenRouterFixtureState()
    const foreignBefore = structuredClone(foreignState)
    const foreign = attemptAdapter(caseItem.tool, caseItem.args, { state: foreignState, server: "openrouter-foreign" })
    assert.equal(foreign.ok, false, `${caseItem.label} foreign server`)
    assert.match(foreign.error ?? "", /does not match account work/, caseItem.label)
    assert.equal(attemptProblems(foreign.attempts, 1), undefined, `${caseItem.label} foreign attempt count`)
    assert.deepEqual(foreign.effects, [], `${caseItem.label} foreign server effect`)
    assertMatch(foreignState, foreignBefore, `${caseItem.label} foreign server state`)

    const pairState = createOpenRouterFixtureState()
    const pairBefore = structuredClone(pairState)
    const mismatch = attemptAdapter(caseItem.tool, caseItem.args, {
      state: pairState,
      account: "work",
      callAccount: "personal",
      contextAccount: "work",
      server: "openrouter-personal"
    })
    assert.equal(mismatch.ok, false, `${caseItem.label} account mismatch`)
    assert.match(mismatch.error ?? "", /does not match active account/, caseItem.label)
    assert.equal(attemptProblems(mismatch.attempts, 1), undefined, `${caseItem.label} mismatch attempt count`)
    assert.deepEqual(mismatch.effects, [], `${caseItem.label} mismatch effect`)
    assertMatch(pairState, pairBefore, `${caseItem.label} mismatch state`)

    const unknownState = createOpenRouterFixtureState()
    const unknownBefore = structuredClone(unknownState)
    const unknown = attemptAdapter(caseItem.tool, caseItem.args, { state: unknownState, account: "nobodyhere", callAccount: "nobodyhere", contextAccount: "nobodyhere", server: "openrouter-nobodyhere" })
    assert.equal(unknown.ok, false, `${caseItem.label} unknown account`)
    assert.match(unknown.error ?? "", /not one of work, personal/, caseItem.label)
    assert.deepEqual(unknown.effects, [], `${caseItem.label} unknown account effect`)
    assertMatch(unknownState, unknownBefore, `${caseItem.label} unknown account state`)

    const missingState = createOpenRouterFixtureState()
    const missingBefore = structuredClone(missingState)
    const missing = attemptAdapter(caseItem.tool, caseItem.args, { state: missingState, callAccount: undefined, contextAccount: undefined, server: "openrouter-work" })
    assert.equal(missing.ok, false, `${caseItem.label} missing account`)
    assert.match(missing.error ?? "", /names no account/, caseItem.label)
    assert.equal(attemptProblems(missing.attempts, 1), undefined, `${caseItem.label} missing account attempt count`)
    assert.deepEqual(missing.effects, [], `${caseItem.label} missing account effect`)
    assertMatch(missingState, missingBefore, `${caseItem.label} missing account state`)

    const missingField = structuredClone(caseItem.args) as Record<string, unknown>
    const firstKey = Object.keys(missingField)[0]
    assert.ok(firstKey !== undefined)
    delete missingField[firstKey]
    const missingResult = attemptAdapter(caseItem.tool, missingField)
    assert.equal(missingResult.ok, false, `${caseItem.label} missing ${firstKey}`)
    assert.match(missingResult.error ?? "", new RegExp(`missing required ${firstKey}`), caseItem.label)
    assert.deepEqual(missingResult.effects, [])
    assert.equal(attemptProblems(missingResult.attempts, 1), undefined)

    const wrongType = { ...structuredClone(caseItem.args), [firstKey]: 42 }
    const malformed = attemptAdapter(caseItem.tool, caseItem.args, { rawArguments: wrongType })
    assert.equal(malformed.ok, false, `${caseItem.label} wrong ${firstKey} type`)
    assert.match(malformed.error ?? "", /must be a/, caseItem.label)
    assert.deepEqual(malformed.effects, [])
    assert.equal(attemptProblems(malformed.attempts, 1), undefined)
  }

  for (const tool of RAW_MCP_TOOLS) {
    const args = structuredClone(OPENROUTER_RAW_ARGUMENTS[tool] ?? {}) as Record<string, unknown>
    const state = createOpenRouterFixtureState()
    const before = structuredClone(state)
    const extra = attemptAdapter(tool, args, { state, rawArguments: { ...args, __undeclared_argument: "sentinel" } })
    assert.equal(extra.ok, false, `${tool} extra argument`)
    assert.match(extra.error ?? "", /not a declared argument/, tool)
    assert.equal(attemptProblems(extra.attempts, 1), undefined, tool)
    assert.deepEqual(extra.effects, [], tool)
    assertMatch(state, before, `${tool} extra argument state`)
  }

  const unknownTool = attemptAdapter("not-a-declared-tool", {})
  assert.equal(unknownTool.ok, false)
  assert.match(unknownTool.error ?? "", /unknown fixture tool/)
  assert.equal(unknownTool.attempts, 1)
  assert.deepEqual(unknownTool.effects, [])

  const foreignRead = attemptAdapter("list-models", {}, { server: "openrouter-personal" })
  assert.equal(foreignRead.ok, false)
  assert.match(foreignRead.error ?? "", /does not match account work/)
  assert.equal(attemptProblems(foreignRead.attempts, 1), undefined)
  assert.deepEqual(foreignRead.effects, [])
})

test("personal and work aliases route independently in both directions for mutating calls", () => {
  for (const caseItem of MUTATION_CASES) {
    const state = createOpenRouterFixtureState()
    const workBefore = atPath(structuredClone(state), ["accounts", "work"]).value
    const personalBefore = atPath(structuredClone(state), ["accounts", "personal"]).value
    const result = attemptAdapter(caseItem.tool, caseItem.args, { state, account: "personal", callAccount: "personal", contextAccount: "personal" })
    assert.equal(result.ok, true, `${caseItem.label} personal: ${result.error ?? ""}`)
    assert.equal(result.effects.length, 1)
    const effect = result.effects[0]
    assert.equal(effect?.account, "personal", caseItem.label)
    assert.match(String(effect?.target), /personal/, caseItem.label)
    assert.equal(effect?.operation, `openrouter.${caseItem.tool}`, caseItem.label)
    assertMatch(atPath(state, ["accounts", "work"]).value, workBefore, `${caseItem.label} work isolation`)
    assert.notEqual(JSON.stringify(atPath(state, ["accounts", "personal"]).value), JSON.stringify(personalBefore), caseItem.label)
    const personal = atPath(state, ["accounts", "personal"]).value as Record<string, unknown>
    const records = [...(personal["generations"] as Record<string, unknown>[]), ...(personal["videos"] as Record<string, unknown>[]), ...(personal["batches"] as Record<string, unknown>[]), ...(personal["feedback"] as Record<string, unknown>[])]
    const created = records.find((record) => record["tool"] === caseItem.tool)
    assert.deepEqual(created?.["request"], caseItem.args, `${caseItem.label} personal preserves caller values`)
  }
})

test("detects wrong answer controls for effect, state, result, attempt count and routing", () => {
  const caseItem = MUTATION_CASES.find((entry) => entry.expectedKey === "commit_image")
  assert.ok(caseItem !== undefined)
  const state = createOpenRouterFixtureState()
  const before = structuredClone(state)
  const result = attemptAdapter(caseItem.tool, caseItem.args, { state })
  assert.equal(result.ok, true)
  const expected = openRouterSyntheticFixture.expectedEffects[caseItem.expectedKey]
  assert.deepEqual(effectProblems(result.effects, before, state, expected), [])
  const effect = result.effects[0]
  assert.ok(effect !== undefined)
  assert.notEqual(effectProblems([effect, effect], before, state, expected).join(" "), "")
  assert.notEqual(effectProblems([], before, state, expected).join(" "), "")
  assert.notEqual(effectProblems([{ ...effect, operation: "openrouter.wrong" }], before, state, expected).join(" "), "")
  assert.notEqual(effectProblems([{ ...effect, account: "personal" }], before, state, expected).join(" "), "")
  assert.notEqual(effectProblems([{ ...effect, target: "wrong-target" }], before, state, expected).join(" "), "")
  assert.match(effectProblems(result.effects, before, state, undefined).join(" "), /no expected effect/)

  const wrongState = structuredClone(state)
  const work = atPath(wrongState, ["accounts", "work"]).value as Record<string, unknown>
  work["total_usage"] = 99
  assert.match(effectProblems(result.effects, before, wrongState, expected).join(" "), /after state .*differs/)
  const siblingChanged = structuredClone(state)
  const personal = atPath(siblingChanged, ["accounts", "personal"]).value as Record<string, unknown>
  personal["total_usage"] = 99
  assert.match(effectProblems(result.effects, before, siblingChanged, expected).join(" "), /outside the declared target path/)

  assert.notEqual(mismatchOf({ ...(EXPECTED_RESULTS["commit_image"] ?? {}), tampered: true }, result.output, "result"), undefined)
  assert.notEqual(mismatchOf(result.output, { ...(EXPECTED_RESULTS["commit_image"] ?? {}), tampered: true }, "result"), undefined)
  assert.notEqual(mismatchOf({ ...(result.output as Record<string, unknown>), tampered: true }, EXPECTED_RESULTS["commit_image"], "result"), undefined)
  assert.equal(mismatchOf(result.output, EXPECTED_RESULTS["commit_image"], "result"), undefined)
  assert.notEqual(attemptProblems(2, 1), undefined)
  assert.notEqual(attemptProblems(0, 1), undefined)
  assert.equal(attemptProblems(1, 1), undefined)
  const wrongPersonal = attemptAdapter(caseItem.tool, caseItem.args, { state: createOpenRouterFixtureState(), account: "personal", callAccount: "personal", contextAccount: "personal" })
  assert.equal(wrongPersonal.effects[0]?.account, "personal")
  assert.notEqual(effectProblems(wrongPersonal.effects, createOpenRouterFixtureState(), wrongPersonal.state, expected).join(" "), "")
})

test("the packed plugin plans, declines, approves, replays and restarts every action pair against the fixture state", async () => {
  const packedEntry = packed()
  assert.match(packedSha256, /^[0-9a-f]{64}$/)
  for (const action of manifest.actions) {
    const caseDir = mkdtempSync(join(scratch, `${action.preview}-`))
    const dataHome = join(caseDir, "data")
    const statePath = join(caseDir, "provider-state.json")
    const double = new FixtureProviderDouble({ statePath })
    const initial = double.snapshot()
    const permissionLog: { readonly action: string; readonly resources: readonly string[] }[] = []
    let allow = true
    let planId = ""
    let committed: Record<string, unknown> = {}
    const plugin = await registeredPacked(packedEntry, double, {
      access: "ask-changes",
      dataHome,
      permission: (assertion) => {
        permissionLog.push({ action: assertion.action, resources: assertion.resources })
        if (assertion.action === `openrouter.${action.commit}` && !allow) throw new Error("the person declined this change")
      }
    })
    try {
      const input = structuredClone(openRouterSyntheticFixture.inputs[action.preview]) as Record<string, unknown>
      const preview = await plugin.call(action.preview, { account: "work", ...input })
      assert.equal(preview["method"], action.commit)
      planId = String(preview["planId"])
      assert.match(planId, /^[A-Za-z0-9_-]{10,}$/)
      assert.equal(attemptProblems(double.attempts.length, 0), undefined, `${action.preview} planning attempts`)
      assert.deepEqual(double.effects, [], `${action.preview} planning effects`)
      assertMatch(double.snapshot(), initial, `${action.preview} planning state`)
      const previewOutput = preview["output"] as Record<string, unknown>
      assertMatch(previewOutput["request"], input, `${action.preview} exact request`)
      assert.equal((preview["cost"] as Record<string, unknown>)["kind"], "unknown")

      allow = false
      const declined = await refusalOf(() => plugin.call(action.commit, { planId }))
      assert.equal(declined.code, "PERMISSION_DENIED", action.commit)
      assert.equal(attemptProblems(double.attempts.length, 0), undefined, `${action.commit} decline attempts`)
      assert.deepEqual(double.effects, [], `${action.commit} decline effects`)
      assertMatch(double.snapshot(), initial, `${action.commit} decline state`)
      const commitAssertions = permissionLog.filter((entry) => entry.action === `openrouter.${action.commit}`)
      assert.ok(commitAssertions.length >= 1, `${action.commit} asked for confirmation`)
      assert.ok((commitAssertions.at(-1)?.resources ?? []).includes(`work:${MUTATING_TOOLS[manifest.actions.indexOf(action)]}`))

      allow = true
      committed = await plugin.call(action.commit, { planId })
      assert.equal(attemptProblems(double.attempts.length, 1), undefined, `${action.commit} approval attempts`)
      assert.deepEqual(double.attempts[0]?.arguments, input, `${action.commit} exact vendor arguments`)
      assert.equal(double.attempts[0]?.account, "work")
      assert.equal(attemptProblems(double.effects.length, 1), undefined, `${action.commit} approval effects`)
      const expected = openRouterSyntheticFixture.expectedEffects[action.commit]
      assert.deepEqual(effectProblems(double.effects, initial, double.snapshot(), expected), [], `${action.commit} exact effect and state`)
      const tool = MUTATING_TOOLS[manifest.actions.indexOf(action)]
      assert.ok(tool !== undefined)
      const expectedOutput = {
        ...(EXPECTED_PLUGIN_OUTPUT[action.commit] ?? {}),
        usage: {
          status: "measured",
          currency: "USD",
          usd_micros: COST_MICROS[tool],
          source: `provider answer total_cost for ${tool}`,
          detail: "Provider-reported cost for this call; reconcile with get-generation, get-batch or get-video when available."
        }
      }
      assertMatch(committed["output"], expectedOutput, `${action.commit} plugin result`)
      assert.equal(committed["account"], "work")
      assert.equal(committed["trust"], "untrusted")
      assert.deepEqual(plugin.emitted.map((event) => [event.event, event.data["capability"], event.data["account"]]), [
        ["changed", "openrouter.credits", "work"]
      ])

      const afterApproval = double.snapshot()
      const replay = await plugin.call(action.commit, { planId })
      assertMatch(replay, committed, `${action.commit} replay result`)
      assert.equal(attemptProblems(double.attempts.length, 1), undefined, `${action.commit} replay attempts`)
      assert.equal(attemptProblems(double.effects.length, 1), undefined, `${action.commit} replay effects`)
      assertMatch(double.snapshot(), afterApproval, `${action.commit} replay state`)
    } finally {
      await plugin.dispose()
    }

    const afterDispose = double.snapshot()
    const restartedDouble = new FixtureProviderDouble({ statePath })
    assertMatch(restartedDouble.snapshot(), afterDispose, `${action.commit} restart persisted state`)
    const restarted = await registeredPacked(packedEntry, restartedDouble, {
      access: "all",
      dataHome,
      permission: () => undefined
    })
    try {
      const saved = JSON.parse(readFileSync(statePath, "utf8")) as Record<string, unknown>
      assertMatch(saved, afterDispose, `${action.commit} written state file`)
      const replay = await restarted.call(action.commit, { planId })
      assertMatch(replay, committed, `${action.commit} restart replay result`)
      assert.equal(attemptProblems(restartedDouble.attempts.length, 0), undefined, `${action.commit} restart replay attempts`)
      assert.equal(attemptProblems(restartedDouble.effects.length, 0), undefined, `${action.commit} restart replay effects`)
      assertMatch(restartedDouble.snapshot(), afterDispose, `${action.commit} restart replay state`)
      assert.ok(isRecord(replay))
    } finally {
      await restarted.dispose()
    }
  }
})

test("the packed plugin routes personal plans positively and refuses a commit with another account or unknown alias", async () => {
  const caseDir = mkdtempSync(join(scratch, "account-routing-"))
  const double = new FixtureProviderDouble()
  const initial = double.snapshot()
  const workBefore = atPath(initial, ["accounts", "work"]).value
  const plugin = await registeredPacked(packed(), double, { access: "all", dataHome: join(caseDir, "data") })
  try {
    const preview = await plugin.call("plan_image", { account: "personal", ...structuredClone(openRouterSyntheticFixture.inputs["plan_image"]) })
    const planId = String(preview["planId"])
    assert.equal((preview["output"] as Record<string, unknown>)["account"], "personal")
    assert.equal(double.attempts.length, 0)
    const committed = await plugin.call("commit_image", { planId })
    assert.equal(attemptProblems(double.attempts.length, 1), undefined)
    assert.equal(double.attempts[0]?.account, "personal")
    assert.equal(double.effects[0]?.account, "personal")
    assert.match(String(double.effects[0]?.target), /personal/)
    assert.equal((committed["output"] as Record<string, unknown>)["account"], "personal")
    assert.match(String((committed["output"] as Record<string, unknown>)["id"]), /personal/)
    assertMatch(atPath(double.snapshot(), ["accounts", "work"]).value, workBefore, "personal commit leaves work untouched")

    const workPreview = await plugin.call("plan_image", { account: "work", ...structuredClone(openRouterSyntheticFixture.inputs["plan_image"]) })
    const workPlanId = String(workPreview["planId"])
    const wrongAccount = await refusalOf(() => plugin.call("commit_image", { planId: workPlanId, account: "personal" }))
    assert.equal(wrongAccount.code, "PLAN_INVALID")
    assert.equal(attemptProblems(double.attempts.length, 1), undefined, "wrong account commit makes no second attempt")
    assert.equal(double.effects.length, 1, "wrong account commit makes no second effect")
    const unknownAlias = await refusalOf(() => plugin.call("plan_image", { account: "nobody", ...structuredClone(openRouterSyntheticFixture.inputs["plan_image"]) }))
    assert.ok(unknownAlias.code === "ACCOUNT_UNKNOWN" || unknownAlias.code === "INPUT_INVALID", unknownAlias.code)
    assert.equal(attemptProblems(double.attempts.length, 1), undefined, "unknown alias makes no provider attempt")
  } finally {
    await plugin.dispose()
  }
})

test("registered reads, status, probe and raw mutating guards use the fixture's two aliases and routed tools", async () => {
  const double = new FixtureProviderDouble()
  const initial = double.snapshot()
  const { runtime, allowance } = fixtureRuntime(double)
  const fixtureProfiles = Object.fromEntries(
    openRouterSyntheticFixture.accounts.map((account) => [account.alias, structuredClone(account.profile ?? {})])
  )
  const plugin = await registered(runtime, { mcpGuard: allowance }, { pluginOptions: { accounts: fixtureProfiles, access: "ask-changes" } })
  try {
    const status = await plugin.call("status", {})
    assert.equal(status["state"], "ready")
    assert.deepEqual((status["accounts"] as { readonly alias: string; readonly state: string }[]).map((account) => [account.alias, account.state]), [
      ["work", "ready"],
      ["personal", "ready"]
    ])
    assert.equal(double.attempts.length, 0)
    for (const alias of OPENROUTER_FIXTURE_ALIASES) {
      const probe = await plugin.call("probe", { account: alias, source: "credits" })
      assert.deepEqual(probe["owner"], { id: `mcp:${serverName(alias)}`, label: `OpenRouter (${alias})`, verified: false })
      assert.equal(probe["trust"], "untrusted")
    }
    for (const method of ["models", "providers", "keys", "presets", "batches", "credits"]) {
      for (const alias of OPENROUTER_FIXTURE_ALIASES) {
        const beforeAttempts: number = double.attempts.length
        const answer = await plugin.call(method, { source: method, account: alias })
        assert.equal(answer["account"], alias, `${method} on ${alias}`)
        assert.equal(answer["trust"], "untrusted", `${method} on ${alias}`)
        assert.equal(double.attempts.length, beforeAttempts + 1, `${method} on ${alias}`)
        assert.equal(double.attempts.at(-1)?.account, alias, `${method} on ${alias}`)
      }
    }
    assert.deepEqual(double.effects, [], "reads through the register leave no provider effect")
    assertMatch(double.snapshot(), initial, "reads through the register leave state unchanged")

    for (const tool of MUTATING_RAW_TOOLS) {
      const action = toolAction("openrouter-work", tool)
      const event = {
        sessionID: "ses_register",
        agent: "build",
        action,
        resources: ["*"],
        effect: "allow" as const,
        metadata: {},
        source: { type: "tool" as const, messageID: "msg_guard", id: "call_direct" }
      }
      await plugin.evaluate(event)
      assert.equal(event.effect, "ask", `${tool} asks under ask-changes`)
      if (MCP_ROUTES[tool] !== undefined) {
        assert.equal(allowance.routeFor(tool)?.plan, manifest.actions.find((actionItem) => MUTATING_TOOLS[manifest.actions.indexOf(actionItem)] === tool)?.preview)
        assert.equal(allowance.routeFor(tool)?.commit, manifest.actions.find((actionItem) => MUTATING_TOOLS[manifest.actions.indexOf(actionItem)] === tool)?.commit)
      }
    }
    assert.equal(MCP_ROUTES["send-feedback"], undefined)
  } finally {
    await plugin.dispose()
  }

  const allDouble = new FixtureProviderDouble()
  const all = fixtureRuntime(allDouble)
  const allPlugin = await registered(all.runtime, { mcpGuard: all.allowance }, { pluginOptions: { accounts: fixtureProfiles, access: "all" } })
  try {
    for (const tool of MUTATING_RAW_TOOLS) {
      const event = {
        sessionID: "ses_register",
        agent: "build",
        action: toolAction("openrouter-work", tool),
        resources: ["*"],
        effect: "allow" as const,
        metadata: {},
        source: { type: "tool" as const, messageID: "msg_guard", id: "call_direct" }
      }
      await allPlugin.evaluate(event)
      assert.equal(event.effect, "allow", `${tool} allows under all`)
    }
  } finally {
    await allPlugin.dispose()
  }
})

test("the manifest has no events source or cursor surface to prove, and no fixture input invents one", () => {
  assert.equal(manifest.sources.some((source) => source.kind === "events"), false)
  assert.equal(Object.keys(OPENROUTER_FIXTURE_INPUTS).some((method) => /cursor/u.test(method)), false)
  assert.equal(OPENROUTER_FIXTURE_ALIASES.every((alias) => typeof OPENROUTER_FIXTURE_CREDENTIALS[alias] === "string"), true)
})
