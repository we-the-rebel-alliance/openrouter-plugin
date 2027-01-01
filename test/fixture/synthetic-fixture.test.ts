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
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { after, test } from "node:test"
import { toolAction } from "@we-the-rebel-alliance/plugin-contract/access"
import {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticEffectInput,
  type SyntheticExpectedEffect,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { createMcpActionAllowance } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest, version as packageVersion } from "../../src/manifest.ts"
import { MCP_ROUTES } from "../../src/mcp-routes.ts"
import { createMcpProvider, serverName } from "../../src/provider/mcp.ts"
import { createProvider, type ToolExecutor } from "../../src/provider/tools.ts"
import {
  OPENROUTER_FIXTURE_ALIASES,
  OPENROUTER_FIXTURE_CREDENTIALS,
  OPENROUTER_FIXTURE_INPUTS,
  OPENROUTER_FIXTURE_REFERENCE,
  OPENROUTER_MCP_TOOLS,
  OPENROUTER_RAW_ARGUMENTS,
  callOpenRouterMcp,
  createFixture,
  createOpenRouterFixtureState,
  openRouterAnswerAsk,
  openRouterExpectedEffect,
  openRouterExpectedEffects,
  openRouterRawArguments,
  openRouterSyntheticFixture,
  type OpenRouterFixtureAlias,
  type OpenRouterFixtureMcpStatus,
  type OpenRouterFixtureSpec
} from "../conformance/synthetic-fixture.ts"
import { CountedStandIn, countedExecutors } from "../support/counted-provider.ts"
import { callFor, entry, runtimeFor } from "../support/handlers.ts"
import { registeredPacked, type PackedToolRunner } from "../support/packed-plugin.ts"
import { registered, type HostRawTool } from "../support/register.ts"

const root = fileURLToPath(new URL("../..", import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), "openrouter-synthetic-fixture-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

function deepFreezeTest<T>(value: T, seen = new WeakSet<object>()): Readonly<T> {
  if (typeof value !== "object" || value === null) return value as Readonly<T>
  if (seen.has(value)) return value as Readonly<T>
  seen.add(value)
  for (const child of Object.values(value as Record<string, unknown>)) deepFreezeTest(child, seen)
  return Object.freeze(value) as Readonly<T>
}

function cloneForTrace<T>(value: T): T {
  try {
    return structuredClone(value)
  } catch {
    return value
  }
}

/** Captured before the supplied factory runs, so the result can be compared with an immutable reference. */
const REFERENCE = deepFreezeTest(cloneForTrace(OPENROUTER_FIXTURE_REFERENCE))

interface ObservedFixture {
  readonly serialized: Record<string, unknown>
  readonly adapters: {
    readonly fetch?: unknown
    readonly answerAsk?: unknown
    readonly mcpCall?: unknown
  }
}

async function loadFixtureGraph(instrument: boolean, label: string): Promise<{
  readonly mod: typeof import("@we-the-rebel-alliance/plugin-contract/conformance")
  readonly observe?: (fixture: SyntheticProviderFixture) => ObservedFixture
}> {
  const source = join(root, "node_modules", "@we-the-rebel-alliance", "plugin-contract", "dist")
  const target = mkdtempSync(join(scratch, `graph-${label}-`))
  cpSync(source, target, { recursive: true })
  const chunks = join(target, "chunks")
  const files = readdirSync(chunks)
    .filter((name) => name.endsWith(".js"))
    .map((name) => join(chunks, name))
  const entries = files.filter((file) => readFileSync(file, "utf8").includes("function serializeSyntheticFixture("))
  if (entries.length !== 1) throw new Error(`expected one serializeSyntheticFixture chunk, found ${entries.length}`)
  if (instrument) appendFileSync(entries[0] as string, "\nexport { serializeSyntheticFixture as observeRealFixture }\n")
  const mod = (await import(pathToFileURL(join(target, "conformance.js")).href)) as typeof import("@we-the-rebel-alliance/plugin-contract/conformance")
  const observe = instrument
    ? ((await import(pathToFileURL(entries[0] as string).href)) as { readonly observeRealFixture: (fixture: SyntheticProviderFixture) => ObservedFixture }).observeRealFixture
    : undefined
  return { mod, ...(observe === undefined ? {} : { observe }) }
}

const cleanGraph = await loadFixtureGraph(false, "clean")
const observedGraph = await loadFixtureGraph(true, "observed")
if (cleanGraph.mod.syntheticProviderFixture === syntheticProviderFixture) throw new Error("the clean graph must load a separate public factory")
if (observedGraph.mod.syntheticProviderFixture === syntheticProviderFixture) throw new Error("the observed graph must load a separate public factory")
if (observedGraph.observe === undefined) throw new Error("the observed graph must expose its own serializer")
const cleanFixture = createFixture(cleanGraph.mod.syntheticProviderFixture as unknown as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture)
if (!cleanGraph.mod.isTrustedSyntheticFixture(cleanFixture as unknown) || isTrustedSyntheticFixture(cleanFixture as unknown)) {
  throw new Error("the separately loaded clean factory must retain trust in its own module only")
}
const observedFixture = createFixture(observedGraph.mod.syntheticProviderFixture as unknown as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture)
if (!observedGraph.mod.isTrustedSyntheticFixture(observedFixture as unknown) || isTrustedSyntheticFixture(observedFixture as unknown)) {
  throw new Error("the separately loaded observed factory must retain trust in its own module only")
}
const observedResult = observedGraph.observe(observedFixture)
if (typeof observedResult.adapters.mcpCall !== "function" || typeof observedResult.adapters.answerAsk !== "function") {
  throw new Error("the observed fixture must retain its actual MCP and ask callbacks")
}
const activeAdapter = observedResult.adapters.mcpCall as FixtureAdapter
const activeAnswerAsk = observedResult.adapters.answerAsk as typeof openRouterAnswerAsk

const capturedSpecs: OpenRouterFixtureSpec[] = []
let capturedFactoryResult: SyntheticProviderFixture | undefined
let capturedFactoryCalls = 0
const publicFactorySpy = new Proxy(syntheticProviderFixture, {
  apply(target, _thisArg, args) {
    capturedFactoryCalls += 1
    if (args.length !== 1) throw new Error("the public factory must receive the spec as its sole argument")
    capturedSpecs.push(args[0] as OpenRouterFixtureSpec)
    const result = Reflect.apply(target, undefined, args) as SyntheticProviderFixture
    capturedFactoryResult = result
    return result
  }
})
const capturedFixture = createFixture(publicFactorySpy)
if (capturedFactoryCalls !== 1) throw new Error("createFixture must call the supplied factory exactly once")
if (capturedSpecs.length !== 1) throw new Error("the injected factory must receive exactly one spec")
if (capturedFixture !== capturedFactoryResult) throw new Error("createFixture returned a different fixture from the supplied factory")
const activeSpec = capturedSpecs[0]
if (activeSpec?.mcp === undefined || activeSpec.mcp.call === undefined) throw new Error("the injected fixture has no MCP callback")
if (activeSpec.answerAsk === undefined) throw new Error("the injected fixture has no ask callback")
if (activeSpec.mcp.call !== callOpenRouterMcp || activeSpec.answerAsk !== openRouterAnswerAsk) {
  throw new Error("the reference spec callbacks must be the independent original references")
}
if (activeAdapter !== callOpenRouterMcp || activeAnswerAsk !== openRouterAnswerAsk) {
  throw new Error("the observed returned fixture adapters must match the independent original references")
}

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

function mutationCasesFor(alias: OpenRouterFixtureAlias): readonly MutationCase[] {
  const raw = openRouterRawArguments(alias)
  return [
    ...manifest.actions.map((action) => {
      const tool = MUTATING_TOOLS[manifest.actions.indexOf(action)]
      if (tool === undefined) throw new Error(`no tool for ${action.id}`)
      return {
        label: action.id,
        expectedKey: action.commit,
        tool,
        args: structuredClone(REFERENCE.inputs[action.preview]) as Record<string, unknown>
      }
    }),
    ...MUTATING_RAW_TOOLS.map((tool) => ({
      label: `mcp:${tool}`,
      expectedKey: `mcp:${tool}`,
      tool,
      args: structuredClone(raw[tool] ?? {})
    }))
  ]
}

const MUTATION_CASES = mutationCasesFor("work")

const COST_TEXT_BY_TOOL: Readonly<Record<string, string | undefined>> = {
  "generate-image": "0.040000",
  "generate-speech": "0.021000",
  "generate-video": "0.350000",
  "transcribe-audio": "0.006000",
  "send-message": "0.000750",
  "send-batch": "0.012000",
  "send-decision": "0.009000"
}

function expectedResultFor(alias: OpenRouterFixtureAlias, expectedKey: string): Record<string, unknown> {
  const expected = openRouterExpectedEffect(alias, expectedKey)
  const tool = expected.operation.slice("openrouter.".length)
  const target = expected.target
  const cost = COST_TEXT_BY_TOOL[tool]
  const action = manifest.actions.find((entry) => entry.commit === expectedKey)
  const request =
    action === undefined
      ? (openRouterRawArguments(alias)[tool] as Record<string, unknown>)
      : (REFERENCE.inputs[action.preview] as Record<string, unknown>)
  switch (tool) {
    case "generate-image":
    case "generate-speech":
      return { data: { id: target, generation_id: target, total_cost: cost } }
    case "generate-video":
      return {
        data: {
          job_id: target,
          generation_id: target.replace(/^job-/, "gen-"),
          status: "pending",
          total_cost: cost
        }
      }
    case "transcribe-audio":
      return {
        data: {
          id: target,
          generation_id: target,
          text: "A short synthetic transcript.",
          total_cost: cost
        }
      }
    case "send-message":
      return { text: "Synthetic reply.", data: { id: target, generation_id: target, total_cost: cost } }
    case "send-batch":
      return { data: { id: target, batch_id: target, status: "validating", total_cost: cost } }
    case "send-decision": {
      const questions = isRecord(request["questions"]) ? request["questions"] : {}
      return {
        data: {
          id: target,
          generation_id: target,
          answers: Object.fromEntries(Object.keys(questions).map((question) => [question, true])),
          total_cost: cost
        }
      }
    }
    case "send-feedback":
      return { data: { id: target, generation_id: request["generation_id"], status: "received" } }
    default:
      throw new Error(`no expected result for ${tool}`)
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

interface PermissionEvent {
  readonly kind: "permission"
  readonly sequence: number
  readonly action: string
  readonly resources: readonly string[]
  readonly decision: "allow" | "deny"
}

interface AttemptEvent {
  readonly kind: "attempt"
  readonly sequence: number
  readonly account: string
  readonly server: string
  readonly tool: string
  readonly arguments: unknown
}

type BoundaryEvent = PermissionEvent | AttemptEvent

function requestProblems(
  actual: readonly BoundaryRequest[],
  expected: readonly { readonly server: string; readonly account?: string; readonly tool: string; readonly arguments: unknown }[]
): string[] {
  if (actual.length !== expected.length) return [`recorded ${actual.length} ordered requests, expected ${expected.length}`]
  const problems: string[] = []
  for (const [index, wanted] of expected.entries()) {
    const problem = mismatchOf(actual[index], { sequence: index + 1, ...wanted }, `request ${index + 1}`)
    if (problem !== undefined) problems.push(problem)
  }
  return problems
}

const FIXTURE_REFUSAL_CODE = "SYNTHETIC_FIXTURE_INVALID"
const FIXTURE_REFUSAL_NEXT_STEP = "Next step: call the synthetic fixture with one declared account, server, tool and argument object."

function fixtureRefusalMessage(detail: string): string {
  return `${FIXTURE_REFUSAL_CODE}: ${detail}. ${FIXTURE_REFUSAL_NEXT_STEP}`
}

function refusalProblems(
  result: AdapterAttempt,
  stateBefore: Record<string, unknown>,
  expectedRequest: { readonly server: string; readonly account?: string; readonly tool: string; readonly arguments: unknown },
  expectedDetail: string
): string[] {
  const expectedMessage = fixtureRefusalMessage(expectedDetail)
  const problems: string[] = []
  if (result.ok) problems.push("refused call was accepted")
  if (result.code !== FIXTURE_REFUSAL_CODE) {
    problems.push(`refusal code ${JSON.stringify(result.code)} != ${JSON.stringify(FIXTURE_REFUSAL_CODE)}`)
  }
  if (result.error !== expectedMessage) {
    problems.push(`refusal error ${JSON.stringify(result.error)} != ${JSON.stringify(expectedMessage)}`)
  }
  if (!sameJson(result.state, stateBefore)) problems.push("refused call changed the complete provider state")
  if (result.effects.length !== 0) problems.push(`refused call recorded ${result.effects.length} effects`)
  problems.push(...requestProblems(result.requests, [expectedRequest]))
  if (result.attempts.length !== 1) {
    problems.push(`refused call recorded ${result.attempts.length} attempts, expected exactly one`)
    return problems
  }
  const attempt = result.attempts[0]
  if (attempt === undefined) return problems
  if (attempt.ok) problems.push("refused attempt was marked ok")
  if (attempt.code !== FIXTURE_REFUSAL_CODE) {
    problems.push(`refused attempt code ${JSON.stringify(attempt.code)} != ${JSON.stringify(FIXTURE_REFUSAL_CODE)}`)
  }
  if (attempt.error !== expectedMessage) {
    problems.push(`refused attempt error ${JSON.stringify(attempt.error)} != ${JSON.stringify(expectedMessage)}`)
  }
  if (attempt.effects.length !== 0) problems.push(`refused attempt recorded ${attempt.effects.length} effects`)
  if (!sameJson(attempt.before, stateBefore) || !sameJson(attempt.after, stateBefore)) {
    problems.push("refused attempt before or after state differs from the complete initial state")
  }
  const requestProblem = mismatchOf(attempt.request, { sequence: 1, ...expectedRequest }, "refused attempt request")
  if (requestProblem !== undefined) problems.push(requestProblem)
  return problems
}

function approvalProblems(events: readonly BoundaryEvent[], action: string, resources: readonly string[]): string[] {
  const problems: string[] = []
  const relevant = events.filter((event): event is PermissionEvent => event.kind === "permission" && event.action === action)
  for (const event of relevant) {
    if (!sameJson(event.resources, resources)) {
      problems.push(`permission ${event.decision} had resources ${JSON.stringify(event.resources)} != ${JSON.stringify(resources)}`)
    }
  }
  const denied = relevant.find((event) => event.decision === "deny" && sameJson(event.resources, resources))
  if (denied === undefined) problems.push("no declined permission decision was evaluated")
  const approval = relevant.find(
    (event) => event.decision === "allow" && sameJson(event.resources, resources) && (denied === undefined || event.sequence > denied.sequence)
  )
  if (approval === undefined) problems.push("no fresh approval permission decision with exact alias, action and resources after refusal")
  const attempts = events.filter((event): event is AttemptEvent => event.kind === "attempt")
  if (attempts.length !== 1) problems.push(`recorded ${attempts.length} dispatch attempts for one approved commit`)
  const attempt = attempts[0]
  if (approval !== undefined && attempt !== undefined && approval.sequence >= attempt.sequence) {
    problems.push("dispatch occurred before the fresh approval permission decision")
  }
  if (approval !== undefined && attempt !== undefined) {
    const between = events.filter(
      (event): event is PermissionEvent =>
        event.kind === "permission" &&
        event.action === action &&
        event.sequence > approval.sequence &&
        event.sequence < attempt.sequence
    )
    if (between.length > 0) problems.push("another permission decision sat between approval and dispatch")
  }
  return problems
}

function unfrozenPaths(value: unknown, path = "reference", found: string[] = [], seen = new WeakSet<object>()): string[] {
  if (typeof value !== "object" || value === null) return found
  if (seen.has(value)) return found
  seen.add(value)
  if (!Object.isFrozen(value)) found.push(path)
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) unfrozenPaths(entry, `${path}[${index}]`, found, seen)
  } else {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) unfrozenPaths(entry, `${path}.${key}`, found, seen)
  }
  return found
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

type FixtureAdapter = NonNullable<NonNullable<OpenRouterFixtureSpec["mcp"]>["call"]>

interface BoundaryRequest {
  readonly sequence: number
  readonly server: unknown
  readonly account?: unknown
  readonly tool: unknown
  readonly arguments: unknown
}

interface AdapterAttemptRecord {
  readonly request: BoundaryRequest
  readonly ok: boolean
  readonly effects: readonly SyntheticEffectInput[]
  readonly before: Record<string, unknown>
  readonly after: Record<string, unknown>
  readonly error?: string
  readonly code?: string
}

interface AdapterAttempt {
  readonly ok: boolean
  readonly attempts: readonly AdapterAttemptRecord[]
  readonly requests: readonly BoundaryRequest[]
  readonly effects: readonly SyntheticEffectInput[]
  readonly state: Record<string, unknown>
  readonly output?: unknown
  readonly error?: string
  readonly code?: string
}

interface AdapterCallOptions {
  readonly state?: Record<string, unknown>
  readonly account?: string | undefined
  readonly callAccount?: string | undefined
  readonly contextAccount?: string | undefined
  readonly server?: string | undefined
  readonly rawArguments?: unknown
  readonly adapter?: FixtureAdapter
}

function requestAccount(options: AdapterCallOptions): string | undefined {
  if (Object.hasOwn(options, "callAccount")) return options.callAccount
  if (Object.hasOwn(options, "account")) return options.account
  return "work"
}

function requestContextAccount(options: AdapterCallOptions): string | undefined {
  if (Object.hasOwn(options, "contextAccount")) return options.contextAccount
  if (Object.hasOwn(options, "account")) return options.account
  return "work"
}

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined
  const code = (error as { readonly code?: unknown }).code
  return typeof code === "string" ? code : undefined
}

/** One boundary over the actual MCP callback captured from the injected factory. */
class AdapterBoundary {
  readonly state: Record<string, unknown>
  readonly requests: BoundaryRequest[] = []
  readonly attempts: AdapterAttemptRecord[] = []
  readonly effects: SyntheticEffectInput[] = []
  private readonly adapter: FixtureAdapter
  private sequence = 0

  constructor(options: { readonly state?: Record<string, unknown>; readonly adapter?: FixtureAdapter } = {}) {
    this.state = options.state ?? createOpenRouterFixtureState()
    this.adapter = options.adapter ?? activeAdapter
  }

  call(tool: string, args: Record<string, unknown>, options: Omit<AdapterCallOptions, "state" | "adapter"> = {}): AdapterAttempt {
    const callAccount = requestAccount(options)
    const contextAccount = requestContextAccount(options)
    const server = Object.hasOwn(options, "server")
      ? options.server
      : callAccount === undefined
        ? "openrouter"
        : callAccount === "work" || callAccount === "personal"
          ? serverName(callAccount)
          : "openrouter-foreign"
    const rawArguments = Object.hasOwn(options, "rawArguments") ? options.rawArguments : args
    const sequence = ++this.sequence
    const request: BoundaryRequest = {
      sequence,
      server: server ?? "openrouter",
      ...(callAccount === undefined ? {} : { account: callAccount }),
      tool,
      arguments: cloneForTrace(rawArguments)
    }
    this.requests.push(request)
    const before = structuredClone(this.state)
    const callEffects: SyntheticEffectInput[] = []
    const context: SyntheticProviderContext = {
      state: this.state,
      ...(contextAccount === undefined ? {} : { account: contextAccount }),
      credentials: { ...OPENROUTER_FIXTURE_CREDENTIALS },
      recordEffect: (effect) => {
        callEffects.push(effect)
        this.effects.push(effect)
      }
    }
    try {
      const output = this.adapter(
        {
          server: String(request.server),
          ...(callAccount === undefined ? {} : { account: callAccount }),
          tool,
          arguments: rawArguments as Record<string, unknown>
        },
        context
      )
      this.attempts.push({ request, ok: true, effects: structuredClone(callEffects), before, after: structuredClone(this.state) })
      return {
        ok: true,
        attempts: [...this.attempts],
        requests: [...this.requests],
        effects: structuredClone(this.effects),
        state: this.state,
        output
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const code = errorCodeOf(error)
      this.attempts.push({
        request,
        ok: false,
        effects: structuredClone(callEffects),
        before,
        after: structuredClone(this.state),
        error: message,
        ...(code === undefined ? {} : { code })
      })
      return {
        ok: false,
        attempts: [...this.attempts],
        requests: [...this.requests],
        effects: structuredClone(this.effects),
        state: this.state,
        error: message,
        ...(code === undefined ? {} : { code })
      }
    }
  }
}

function attemptAdapter(tool: string, args: Record<string, unknown>, options: AdapterCallOptions = {}): AdapterAttempt {
  const boundary = new AdapterBoundary({
    ...(options.state === undefined ? {} : { state: options.state }),
    ...(options.adapter === undefined ? {} : { adapter: options.adapter })
  })
  return boundary.call(tool, args, options)
}

interface FixtureProviderAttempt {
  readonly request: { readonly account: string; readonly server: string; readonly tool: string; readonly arguments: unknown }
  readonly before: Record<string, unknown>
  after: Record<string, unknown>
  ok: boolean
  effects: SyntheticEffectInput[]
  effectCount: number
  error?: string
  code?: string
}

interface FixtureProviderOptions {
  readonly statePath?: string
  readonly initialState?: Record<string, unknown>
  readonly adapter?: FixtureAdapter
  readonly observe?: (event: { readonly kind: "attempt"; readonly account: string; readonly server: string; readonly tool: string; readonly arguments: unknown }) => void
}

/** A provider double over the actual fixture adapter callback, with a persistent state file for restart proofs. */
class FixtureProviderDouble implements PackedToolRunner {
  state: Record<string, unknown>
  readonly attempts: FixtureProviderAttempt[] = []
  readonly effects: SyntheticEffectInput[] = []
  private readonly statePath: string | undefined
  private readonly adapter: FixtureAdapter
  private readonly observe: FixtureProviderOptions["observe"]

  constructor(options: FixtureProviderOptions = {}) {
    this.statePath = options.statePath
    this.adapter = options.adapter ?? activeAdapter
    this.observe = options.observe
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

  run(account: string, tool: string, input: unknown): { readonly output?: unknown } {
    const server = serverName(account)
    const args = cloneForTrace(input)
    this.observe?.({ kind: "attempt", account, server, tool, arguments: cloneForTrace(args) })
    const attempt: FixtureProviderAttempt = {
      request: { account, server, tool, arguments: cloneForTrace(args) },
      before: this.snapshot(),
      after: this.snapshot(),
      ok: false,
      effects: [],
      effectCount: 0
    }
    this.attempts.push(attempt)
    const context: SyntheticProviderContext = {
      state: this.state,
      account,
      credentials: { ...OPENROUTER_FIXTURE_CREDENTIALS },
      recordEffect: (effect) => {
        this.effects.push(effect)
        attempt.effects.push(effect)
        attempt.effectCount += 1
      }
    }
    try {
      const output = this.adapter(
        { server, account, tool, arguments: cloneForTrace(args) as Record<string, unknown> },
        context
      )
      attempt.ok = true
      attempt.after = this.snapshot()
      this.persist()
      return { output }
    } catch (error) {
      attempt.error = error instanceof Error ? error.message : String(error)
      const code = errorCodeOf(error)
      if (code !== undefined) attempt.code = code
      attempt.after = this.snapshot()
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
        return double.run(alias, tool, input)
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

function referenceResponses(): Record<OpenRouterFixtureAlias, Record<string, Record<string, unknown>>> {
  return REFERENCE.responses as unknown as Record<OpenRouterFixtureAlias, Record<string, Record<string, unknown>>>
}

function expectedSourceData(method: string, alias: OpenRouterFixtureAlias): Record<string, unknown> {
  const raw = referenceResponses()[alias]
  const dataOf = (tool: string): unknown => (raw[tool] as { readonly data?: unknown } | undefined)?.data
  if (method === "models") {
    const models = dataOf("list-models") as readonly Record<string, unknown>[]
    return {
      columns: [
        { key: "id", label: "Model" },
        { key: "name", label: "Name" },
        { key: "context_length", label: "Context length" },
        { key: "prompt_usd_per_token", label: "Prompt USD/token" },
        { key: "completion_usd_per_token", label: "Completion USD/token" },
        { key: "output_modalities", label: "Output modalities" }
      ],
      rows: models.map((model) => ({
        id: model["id"],
        name: model["name"],
        context_length: model["context_length"],
        prompt_usd_per_token: (model["pricing"] as Record<string, unknown>)["prompt"],
        completion_usd_per_token: (model["pricing"] as Record<string, unknown>)["completion"],
        output_modalities: Array.isArray(model["output_modalities"]) ? (model["output_modalities"] as string[]).join(", ") : null
      })),
      truncated: false,
      rowCount: models.length
    }
  }
  if (method === "providers") {
    const providers = dataOf("list-providers") as readonly Record<string, unknown>[]
    return {
      columns: [
        { key: "provider", label: "Provider" },
        { key: "name", label: "Name" },
        { key: "latency_ms", label: "Latency (ms)" },
        { key: "uptime_percent", label: "Uptime (%)" }
      ],
      rows: providers.map((provider) => ({
        provider: provider["id"],
        name: provider["name"],
        latency_ms: provider["latency_ms"],
        uptime_percent: provider["uptime_percent"]
      })),
      truncated: false,
      rowCount: providers.length
    }
  }
  if (method === "keys") {
    const key = dataOf("get-current-key") as Record<string, unknown>
    return {
      columns: [
        { key: "label", label: "Key label" },
        { key: "limit_usd", label: "Limit (USD)" },
        { key: "limit_remaining_usd", label: "Remaining (USD)" },
        { key: "usage_usd", label: "Usage (USD)" },
        { key: "limit_reset", label: "Limit reset" },
        { key: "is_free_tier", label: "Free tier" }
      ],
      rows: [
        {
          label: key["label"],
          limit_usd: key["limit"],
          limit_remaining_usd: key["limit_remaining"],
          usage_usd: key["usage"],
          limit_reset: key["limit_reset"],
          is_free_tier: key["is_free_tier"]
        }
      ],
      truncated: false,
      rowCount: 1
    }
  }
  if (method === "presets") {
    const presets = dataOf("list-presets") as readonly Record<string, unknown>[]
    return {
      items: presets.map((preset) => ({
        id: preset["slug"],
        text: preset["name"],
        note: preset["description"]
      })),
      editable: false
    }
  }
  if (method === "batches") {
    const batches = dataOf("list-batches") as readonly Record<string, unknown>[]
    return {
      columns: [
        { key: "id", label: "Batch" },
        { key: "status", label: "Status" },
        { key: "endpoint", label: "Endpoint" },
        { key: "model", label: "Model" },
        { key: "created_at", label: "Created" },
        { key: "completed_at", label: "Completed" }
      ],
      rows: batches.map((batch) => ({
        id: batch["id"],
        status: batch["status"] ?? null,
        endpoint: batch["endpoint"] ?? null,
        model: batch["model"] ?? null,
        created_at: batch["created_at"] ?? null,
        completed_at: batch["completed_at"] ?? null
      })),
      truncated: false,
      rowCount: batches.length
    }
  }
  if (method === "credits") {
    const totals = dataOf("get-credits") as Record<string, unknown>
    const purchased = Number(totals["total_credits"])
    const used = Number(totals["total_usage"])
    const money = (value: number): number => Number(value.toFixed(2))
    return {
      label: "Credit remaining",
      value: money(Math.max(purchased - used, 0)),
      unit: "USD",
      delta: { value: money(used), direction: "down" }
    }
  }
  throw new Error(`no source expectation for ${method}`)
}

function observationProblems(observation: ObservedFixture): string[] {
  const problems: string[] = []
  const serialized = observation.serialized
  if (serialized["plugin"] !== REFERENCE.plugin) problems.push("serialized plugin identity differs")
  if (!sameJson(serialized["accounts"], REFERENCE.accounts)) problems.push("serialized accounts differ")
  if (!sameJson(serialized["state"], REFERENCE.state)) problems.push("serialized state differs")
  if (!sameJson(serialized["inputs"], REFERENCE.inputs)) problems.push("serialized inputs differ")
  if (!sameJson(serialized["expectedEffects"], REFERENCE.expectedEffects.work)) problems.push("serialized expectedEffects differ")
  if (!sameJson(serialized["mcpTools"], REFERENCE.tools)) problems.push("serialized MCP tool declarations differ")
  if (Object.hasOwn(serialized, "uncertain")) problems.push("serialized fixture carries unexpected uncertainty")
  if (serialized["hasFetch"] !== false) problems.push("serialized fixture exposes a fetch adapter")
  if (serialized["hasMcp"] !== true) problems.push("serialized fixture has no MCP backend")
  if (serialized["hasAnswerAsk"] !== true) problems.push("serialized fixture has no ask adapter")
  if (serialized["hasMcpCall"] !== true) problems.push("serialized fixture has no MCP callback")
  if (observation.adapters.fetch !== undefined) problems.push("returned fixture has a fetch adapter")
  if (observation.adapters.mcpCall !== callOpenRouterMcp) problems.push("returned MCP callback identity differs from the independent reference")
  if (observation.adapters.answerAsk !== openRouterAnswerAsk) problems.push("returned ask adapter identity differs from the independent reference")
  return problems
}

test("the captured reference, immutable exports and injected public factory agree on identity, payloads, responses and state", () => {
  assert.equal(isTrustedSyntheticFixture(capturedFixture), true)
  assert.equal(isTrustedSyntheticFixture(openRouterSyntheticFixture), true)
  assert.equal(REFERENCE.plugin, "openrouter")
  assert.equal(capturedFixture.plugin, REFERENCE.plugin)
  assert.equal(openRouterSyntheticFixture.plugin, REFERENCE.plugin)
  assert.deepEqual(capturedFixture.accounts, REFERENCE.accounts)
  assert.deepEqual(capturedFixture.state, REFERENCE.state)
  assert.deepEqual(capturedFixture.inputs, REFERENCE.inputs)
  assert.deepEqual(capturedFixture.expectedEffects, REFERENCE.expectedEffects.work)
  assert.deepEqual(openRouterExpectedEffects("work"), REFERENCE.expectedEffects.work)
  assert.deepEqual(openRouterExpectedEffects("personal"), REFERENCE.expectedEffects.personal)
  assert.deepEqual(openRouterSyntheticFixture.inputs, REFERENCE.inputs)
  assert.deepEqual(openRouterSyntheticFixture.expectedEffects, REFERENCE.expectedEffects.work)
  assert.deepEqual(activeSpec.plugin, REFERENCE.plugin)
  assert.deepEqual(activeSpec.accounts, REFERENCE.accounts)
  assert.deepEqual(activeSpec.state, REFERENCE.state)
  assert.deepEqual(activeSpec.inputs, REFERENCE.inputs)
  assert.deepEqual(activeSpec.expectedEffects, REFERENCE.expectedEffects.work)
  assert.deepEqual(activeSpec.mcp?.tools, REFERENCE.tools)
  assert.deepEqual(unfrozenPaths(activeSpec), [])
  assert.equal(Object.isFrozen(activeSpec), true)
  assert.deepEqual(observationProblems(observedResult), [])
  assert.deepEqual(cleanFixture.plugin, REFERENCE.plugin)
  assert.deepEqual(cleanFixture.accounts, REFERENCE.accounts)
  assert.deepEqual(cleanFixture.state, REFERENCE.state)
  assert.deepEqual(cleanFixture.inputs, REFERENCE.inputs)
  assert.deepEqual(cleanFixture.expectedEffects, REFERENCE.expectedEffects.work)
  assert.deepEqual(unfrozenPaths(cleanFixture), [])
  assert.equal(typeof activeAdapter, "function")
  assert.equal(activeAnswerAsk({ action: "openrouter.commit_image", resources: ["work:generate-image"], probe: "refusal" }), "deny")
  for (const probe of ["normal", "approval", "repeat", "uncertain"] as const) {
    assert.equal(activeAnswerAsk({ action: "openrouter.commit_image", resources: ["work:generate-image"], probe }), "approve")
  }
  assert.deepEqual(unfrozenPaths(REFERENCE), [])
  assert.deepEqual(unfrozenPaths(OPENROUTER_FIXTURE_INPUTS), [])
  assert.deepEqual(unfrozenPaths(OPENROUTER_RAW_ARGUMENTS), [])
  assert.deepEqual(unfrozenPaths(OPENROUTER_MCP_TOOLS), [])
  assert.deepEqual(unfrozenPaths(capturedFixture.inputs), [])
  assert.deepEqual(unfrozenPaths(capturedFixture.expectedEffects), [])
  assert.deepEqual(unfrozenPaths(capturedFixture.state), [])

  assert.throws(() => {
    ;(OPENROUTER_FIXTURE_INPUTS as Record<string, unknown>)["plan_image"] = {}
  }, TypeError)
  assert.throws(() => {
    ;((OPENROUTER_RAW_ARGUMENTS["generate-image"] as Record<string, unknown>)["prompt"]) = "tampered"
  }, TypeError)
  assert.throws(() => {
    ;((OPENROUTER_MCP_TOOLS[0] as { arguments: Record<string, unknown> }).arguments["tampered"]) = true
  }, TypeError)
  assert.throws(() => {
    ;((REFERENCE.responses.work as Record<string, unknown>)["list-models"]) = {}
  }, TypeError)

  const fresh = createFixture((spec) => syntheticProviderFixture(spec))
  assert.equal(isTrustedSyntheticFixture(fresh), true)
  assert.deepEqual(fresh.inputs, REFERENCE.inputs)
  assert.deepEqual(fresh.state, REFERENCE.state)
  assert.deepEqual(fresh.expectedEffects, REFERENCE.expectedEffects.work)
  assert.deepEqual(OPENROUTER_FIXTURE_INPUTS, REFERENCE.inputs)
  assert.deepEqual(OPENROUTER_RAW_ARGUMENTS, REFERENCE.rawArguments.work)
  assert.deepEqual(OPENROUTER_MCP_TOOLS, REFERENCE.tools)

  const faultyPublicTrials: readonly { readonly label: string; readonly mutate: (spec: OpenRouterFixtureSpec) => SyntheticProviderFixture }[] = [
    { label: "identity", mutate: (spec) => syntheticProviderFixture({ ...spec, plugin: "other" }) },
    {
      label: "state",
      mutate: (spec) => syntheticProviderFixture({ ...spec, state: { ...spec.state, unexpected: true } })
    },
    {
      label: "inputs",
      mutate: (spec) => {
        const inputs = structuredClone(spec.inputs) as Record<string, Record<string, unknown>>
        const planImage = inputs["plan_image"]
        if (planImage !== undefined) planImage["prompt"] = "tampered"
        return syntheticProviderFixture({ ...spec, inputs })
      }
    },
    {
      label: "uncertain",
      mutate: (spec) => syntheticProviderFixture({ ...spec, uncertain: { method: "unexpected_method" } })
    }
  ]
  for (const trial of faultyPublicTrials) {
    let calls = 0
    let returned = false
    assert.throws(
      () => {
        const result = createFixture((spec) => {
          calls += 1
          return trial.mutate(spec as OpenRouterFixtureSpec)
        })
        returned = result !== undefined
      },
      /SYNTHETIC_FIXTURE_MISMATCH/,
      trial.label
    )
    assert.equal(calls, 1, `${trial.label} factory calls`)
    assert.equal(returned, false, `${trial.label} returned`)
  }

  const malformedResultTrials: readonly { readonly label: string; readonly mutate: (copy: Record<string, unknown>) => void }[] = [
    { label: "null accounts", mutate: (copy) => { copy["accounts"] = null } },
    {
      label: "hidden uncertain",
      mutate: (copy) => {
        Object.defineProperty(copy, "uncertain", { value: Object.freeze({ method: "extra" }), enumerable: false, configurable: true, writable: true })
      }
    },
    { label: "extra field", mutate: (copy) => { copy["extra"] = null } },
    { label: "hidden symbol", mutate: (copy) => { Object.defineProperty(copy, Symbol("extra"), { value: true, enumerable: false }) } },
    { label: "accounts", mutate: (copy) => { copy["accounts"] = [{ alias: "unrelated" }] } }
  ]
  for (const trial of malformedResultTrials) {
    let calls = 0
    let returned = false
    assert.throws(
      () => {
        const result = createFixture((spec) => {
          calls += 1
          const copy: Record<string, unknown> = { ...syntheticProviderFixture(spec) }
          trial.mutate(copy)
          return Object.freeze(copy) as unknown as SyntheticProviderFixture
        })
        returned = result !== undefined
      },
      /SYNTHETIC_FIXTURE_MISMATCH/,
      trial.label
    )
    assert.equal(calls, 1, `${trial.label} factory calls`)
    assert.equal(returned, false, `${trial.label} returned`)
  }

  const writableCopy = structuredClone(capturedFixture) as unknown as Record<string, unknown>
  assert.throws(
    () => createFixture(() => writableCopy as unknown as SyntheticProviderFixture),
    /SYNTHETIC_FIXTURE_MISMATCH:.*not frozen|writable|configurable/
  )
  const newerShape = deepFreezeTest({ ...capturedFixture, options: {}, mcpStatus: {} })
  for (const [label, source] of [["pinned", capturedFixture], ["newer", newerShape]] as const) {
    let getterCalls = 0
    const accessorCopy: Record<string, unknown> = { ...source }
    Object.defineProperty(accessorCopy, "plugin", {
      enumerable: true,
      configurable: true,
      get: () => {
        getterCalls += 1
        return REFERENCE.plugin
      }
    })
    Object.freeze(accessorCopy)
    assert.throws(
      () => createFixture(() => accessorCopy as unknown as SyntheticProviderFixture),
      /SYNTHETIC_FIXTURE_MISMATCH:.*not an own data property/
    )
    assert.equal(getterCalls, 0, `${label} result plugin getter must never be invoked`)
  }

})

test("separately loaded graphs prove returned adapters, tool declarations and ask decisions, and hidden substitutions fail at the caller boundary", () => {
  assert.deepEqual(observationProblems(observedResult), [])
  assert.deepEqual(observedResult.serialized["mcpTools"], REFERENCE.tools)
  assert.equal(observedResult.adapters.mcpCall, callOpenRouterMcp)
  assert.equal(observedResult.adapters.answerAsk, openRouterAnswerAsk)
  const probeBoundary = new AdapterBoundary({ adapter: activeAdapter })
  const probeRead = probeBoundary.call("list-models", {}, { account: "work", callAccount: "work", contextAccount: "work" })
  assert.equal(probeRead.ok, true)
  assertMatch(probeRead.output, REFERENCE.responses.work["list-models"], "returned callback read answer")
  const probeMutation = probeBoundary.call("generate-image", structuredClone(REFERENCE.inputs["plan_image"]!), {
    account: "work",
    callAccount: "work",
    contextAccount: "work"
  })
  assert.equal(probeMutation.ok, true)
  assert.deepEqual(
    effectProblems(probeMutation.effects, createOpenRouterFixtureState(), probeBoundary.state, openRouterExpectedEffect("work", "commit_image")),
    []
  )
  assert.equal(activeAnswerAsk({ action: "openrouter.commit_image", resources: ["work:generate-image"], probe: "refusal" }), "deny")
  assert.equal(activeAnswerAsk({ action: "openrouter.commit_image", resources: ["work:generate-image"], probe: "approval" }), "approve")

  const substitutions: readonly {
    readonly label: string
    readonly mutate: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture
    readonly expectedProblem: RegExp
    readonly publicRefusal?: boolean
    readonly untrusted?: boolean
  }[] = [
    {
      label: "mcp.call",
      mutate: (spec) =>
        observedGraph.mod.syntheticProviderFixture({
          ...spec,
          mcp: { tools: spec.mcp?.tools ?? [], call: () => ({ data: { id: "wrong" } }) }
        }),
      expectedProblem: /MCP callback identity/
    },
    {
      label: "mcp.tools",
      mutate: (spec) =>
        observedGraph.mod.syntheticProviderFixture({
          ...spec,
          mcp: { tools: [], call: spec.mcp?.call ?? callOpenRouterMcp }
        }),
      expectedProblem: /MCP tool declarations/
    },
    {
      label: "answerAsk",
      mutate: (spec) =>
        observedGraph.mod.syntheticProviderFixture({
          ...spec,
          answerAsk: () => "deny"
        }),
      expectedProblem: /ask adapter identity/
    },
    {
      label: "fetch",
      mutate: (spec) =>
        observedGraph.mod.syntheticProviderFixture({
          ...spec,
          fetch: () => ({ status: 200, body: {} })
        }),
      expectedProblem: /fetch adapter/
    },
    {
      label: "uncertain",
      mutate: (spec) =>
        observedGraph.mod.syntheticProviderFixture({
          ...spec,
          uncertain: { method: "unexpected_method" }
        }),
      expectedProblem: /uncertainty/,
      publicRefusal: true
    },
    {
      label: "ownership",
      mutate: (spec) => {
        const state = structuredClone(spec.state) as { accounts: { work: { generations: { generation_id: string }[] } } }
        const owned = state.accounts.work.generations[0]
        if (owned === undefined) throw new Error("missing owned fixture record")
        owned.generation_id = "gen-synthetic-seed-personal"
        return observedGraph.mod.syntheticProviderFixture({ ...spec, state })
      },
      expectedProblem: /serialized state differs/,
      publicRefusal: true
    },
    {
      label: "other-module",
      mutate: (spec) => cleanGraph.mod.syntheticProviderFixture(spec),
      expectedProblem: /SYNTHETIC_FIXTURE_UNTRUSTED/,
      untrusted: true
    },
    {
      label: "clone",
      mutate: (spec) => Object.freeze({ ...observedGraph.mod.syntheticProviderFixture(spec) }) as SyntheticProviderFixture,
      expectedProblem: /SYNTHETIC_FIXTURE_UNTRUSTED/,
      untrusted: true
    }
  ]
  const observe = observedGraph.observe
  if (observe === undefined) throw new Error("the observed graph must expose its observation")
  for (const trial of substitutions) {
    let calls = 0
    let receivedSpec: SyntheticProviderFixtureSpec | undefined
    let rawFixture: SyntheticProviderFixture | undefined
    const factory = (spec: SyntheticProviderFixtureSpec): SyntheticProviderFixture => {
      calls += 1
      receivedSpec = spec
      const result = trial.mutate(spec)
      rawFixture = result
      return result
    }
    if (trial.publicRefusal === true) {
      assert.throws(() => createFixture(factory), /SYNTHETIC_FIXTURE_MISMATCH/, trial.label)
    } else {
      const fixture = createFixture(factory)
      if (trial.untrusted === true) {
        assert.equal(observedGraph.mod.isTrustedSyntheticFixture(fixture as unknown), false, `${trial.label} caller ownership`)
        assert.throws(() => observe(fixture), trial.expectedProblem, `${trial.label} caller observation`)
      } else {
        assert.equal(observedGraph.mod.isTrustedSyntheticFixture(fixture as unknown), true, `${trial.label} matching module trust`)
        assert.match(observationProblems(observe(fixture)).join(" "), trial.expectedProblem, trial.label)
      }
    }
    assert.equal(calls, 1, `${trial.label} factory calls`)
    assert.ok(receivedSpec !== undefined)
    assert.equal(rawFixture !== undefined, true, `${trial.label} produced result`)
    assert.equal(Object.isFrozen(receivedSpec), true, `${trial.label} original spec frozen`)
    assert.deepEqual(unfrozenPaths(receivedSpec), [], `${trial.label} original spec recursively frozen`)
    assert.equal(receivedSpec.mcp?.call, callOpenRouterMcp, `${trial.label} original callback intact`)
    assert.equal(receivedSpec.answerAsk, openRouterAnswerAsk, `${trial.label} original ask intact`)
    assert.equal(receivedSpec.fetch, undefined, `${trial.label} original fetch absent`)
    assert.equal(receivedSpec.uncertain, undefined, `${trial.label} original uncertainty absent`)
    assert.deepEqual(receivedSpec.mcp?.tools, REFERENCE.tools, `${trial.label} original tools intact`)
    assert.deepEqual(receivedSpec.state, REFERENCE.state, `${trial.label} original ownership intact`)
    assert.deepEqual(receivedSpec.accounts, REFERENCE.accounts, `${trial.label} original accounts intact`)
    if (trial.publicRefusal === true) {
      assert.ok(rawFixture !== undefined)
      const problems = observationProblems(observe(rawFixture)).join(" ")
      assert.match(problems, trial.expectedProblem, `${trial.label} caller observation`)
    }
  }

})

test("the immutable reference matches the independent synthetic catalogue, seed state and complete read responses", () => {
  const models = [
    {
      id: "synthetic/atlas-1",
      name: "Atlas One",
      input_modalities: ["text", "image"],
      output_modalities: ["text", "image"],
      context_length: 128000,
      pricing: { prompt: "0.000001", completion: "0.000003", image: "0.04" }
    },
    {
      id: "synthetic/echo-mini",
      name: "Echo Mini",
      input_modalities: ["text"],
      output_modalities: ["text"],
      context_length: 32000,
      pricing: { prompt: "0.0000002", completion: "0.0000006" }
    },
    {
      id: "synthetic/tide-speech",
      name: "Tide Speech",
      input_modalities: ["text"],
      output_modalities: ["audio"],
      context_length: 8000,
      pricing: { prompt: "0.0000004", completion: "0.000001", audio: "0.00002" }
    }
  ]
  const providers = [
    { id: "harbour-fast", name: "Harbour Fast", latency_ms: 420, uptime_percent: 99.9 },
    { id: "harbour-cheap", name: "Harbour Cheap", latency_ms: 810, uptime_percent: 99.2 }
  ]
  const presets = [
    { slug: "synthetic-research", name: "Synthetic research", description: "Balanced research preset for synthetic fixtures." },
    { slug: "synthetic-build", name: "Synthetic build", description: "Terse build preset with a low reasoning effort." }
  ]
  const responses = referenceResponses()
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    assertMatch(responses[alias]?.["list-models"], { data: models }, `${alias} models`)
    assertMatch(responses[alias]?.["list-providers"], { data: providers }, `${alias} providers`)
    assertMatch(responses[alias]?.["list-presets"], { data: presets }, `${alias} presets`)
  }
  assertMatch(
    responses.work["get-generation"],
    {
      data: {
        id: "gen-synthetic-seed-work",
        generation_id: "gen-synthetic-seed-work",
        tool: "seed",
        status: "completed",
        model: "synthetic/echo-mini",
        total_cost: "0.001000",
        text: "Synthetic seed generation."
      }
    },
    "work seed generation"
  )
  assertMatch(
    responses.personal["get-generation"],
    {
      data: {
        id: "gen-synthetic-seed-personal",
        generation_id: "gen-synthetic-seed-personal",
        tool: "seed",
        status: "completed",
        model: "synthetic/echo-mini",
        total_cost: "0.001000",
        text: "Synthetic personal seed generation."
      }
    },
    "personal seed generation"
  )
  assertMatch(
    responses.work["get-video"],
    {
      data: {
        job_id: "job-synthetic-seed-work",
        generation_id: "gen-synthetic-seed-video-work",
        tool: "seed",
        status: "completed",
        model: "synthetic/echo-mini",
        total_cost: "0.350000",
        request: { model: "synthetic/echo-mini", duration: 4 }
      }
    },
    "work seed video"
  )
  assertMatch(
    responses.personal["get-video"],
    {
      data: {
        job_id: "job-synthetic-seed-personal",
        generation_id: "gen-synthetic-seed-video-personal",
        tool: "seed",
        status: "completed",
        model: "synthetic/echo-mini",
        total_cost: "0.350000",
        request: { model: "synthetic/echo-mini", duration: 4 }
      }
    },
    "personal seed video"
  )
  assertMatch(
    responses.work["get-batch"],
    {
      data: {
        id: "batch_synthetic_seed_work",
        batch_id: "batch_synthetic_seed_work",
        tool: "seed",
        status: "completed",
        endpoint: "/v1/chat/completions",
        model: "synthetic/echo-mini",
        created_at: "2027-01-15T07:00:00.000Z",
        completed_at: "2027-01-15T07:30:00.000Z"
      }
    },
    "work seed batch"
  )
  assertMatch(
    responses.personal["get-batch"],
    {
      data: {
        id: "batch_synthetic_seed_personal",
        batch_id: "batch_synthetic_seed_personal",
        tool: "seed",
        status: "completed",
        endpoint: "/v1/responses",
        model: "synthetic/echo-mini",
        created_at: "2027-01-15T07:00:00.000Z",
        completed_at: "2027-01-15T07:15:00.000Z"
      }
    },
    "personal seed batch"
  )
  assertMatch(responses.work["get-credits"], { data: { total_credits: 20, total_usage: 7.5 } }, "work credits")
  assertMatch(responses.personal["get-credits"], { data: { total_credits: 5, total_usage: 1.25 } }, "personal credits")
  assertMatch(
    responses.work["get-current-key"],
    {
      data: {
        label: "synthetic work key",
        limit: 100,
        limit_remaining: 50,
        usage: 50,
        limit_reset: "monthly",
        is_free_tier: false,
        hash: "synthetic-hash-should-not-appear"
      }
    },
    "work key"
  )
  assertMatch(
    responses.personal["get-current-key"],
    {
      data: {
        label: "synthetic personal key",
        limit: 100,
        limit_remaining: 50,
        usage: 50,
        limit_reset: "monthly",
        is_free_tier: false,
        hash: "synthetic-hash-should-not-appear"
      }
    },
    "personal key"
  )
  assertMatch(openRouterExpectedEffect("work", "commit_image").state.before, REFERENCE.state.accounts.work, "work initial state")
  assertMatch(
    openRouterExpectedEffect("personal", "commit_image").state.before,
    REFERENCE.state.accounts.personal,
    "personal initial state"
  )
  assert.deepEqual(
    Object.keys(referenceResponses().work).sort(),
    [...READ_RAW_TOOLS].sort(),
    "reference carries a complete read response for every non-mutating raw MCP tool"
  )
  assert.deepEqual(REFERENCE.validation.ruleNames, [...RAW_MCP_TOOLS].sort())
})

test("createFixture forwards the caller's public factory and opts into newer kit controls without widening pinned use", () => {
  const captured: OpenRouterFixtureSpec[] = []
  const fixture = createFixture(
    (spec) => {
      const typed = spec as OpenRouterFixtureSpec
      if (Array.isArray(typed.mcp?.tools) && typeof typed.mcp?.call === "function" && typeof typed.answerAsk === "function") {
        captured.push(typed)
      }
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
  assert.deepEqual(fixture.inputs, REFERENCE.inputs)
  assert.deepEqual(fixture.expectedEffects, REFERENCE.expectedEffects.work)
  assert.deepEqual(fixture.state, REFERENCE.state)

  const defaultCapture: OpenRouterFixtureSpec[] = []
  createFixture((value) => {
    const typed = value as OpenRouterFixtureSpec
    if (Array.isArray(typed.mcp?.tools) && typeof typed.mcp?.call === "function" && typeof typed.answerAsk === "function") {
      defaultCapture.push(typed)
    }
    return syntheticProviderFixture(value)
  })
  assert.equal(Object.hasOwn(defaultCapture[0] ?? {}, "mcpStatus"), false)
  assert.equal(Object.hasOwn(defaultCapture[0] ?? {}, "options"), false)
  const statuses: Record<string, OpenRouterFixtureMcpStatus> = { "openrouter-work": { status: "failed", error: "Synthetic failure." } }
  const statusFixture = createFixture(syntheticProviderFixture, { mcpStatus: statuses })
  assert.equal(isTrustedSyntheticFixture(statusFixture), true)

  const publicCopy = (options?: Record<string, unknown>, mcpStatus?: Record<string, OpenRouterFixtureMcpStatus>): SyntheticProviderFixture => {
    const copy = structuredClone(capturedFixture) as unknown as Record<string, unknown>
    if (options !== undefined) copy["options"] = structuredClone(options)
    if (mcpStatus !== undefined) copy["mcpStatus"] = structuredClone(mcpStatus)
    return deepFreezeTest(copy) as unknown as SyntheticProviderFixture
  }
  assert.doesNotThrow(() => createFixture(() => publicCopy()))
  assert.doesNotThrow(() => createFixture(() => publicCopy({}, {})))
  assert.doesNotThrow(() =>
    createFixture(() => publicCopy({ oauth: { redirectUri: "http://127.0.0.1:53682/callback" } }, statuses), {
      options: { oauth: { redirectUri: "http://127.0.0.1:53682/callback" } },
      mcpStatus: statuses
    })
  )
  assert.throws(() => createFixture(() => publicCopy({ unexpected: true }, {})), /SYNTHETIC_FIXTURE_MISMATCH:.*options/)
  assert.throws(() => createFixture(() => publicCopy({}, { "openrouter-work": { status: "connected" } })), /SYNTHETIC_FIXTURE_MISMATCH/)
  assert.throws(() => createFixture(() => publicCopy({}, undefined)), /both be present or both absent/)
})

test("the fixture adapter drives every action commit and every mutating raw MCP method with exact independent effects and results", () => {
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const caseItem of mutationCasesFor(alias)) {
      const boundary = new AdapterBoundary()
      const initial = structuredClone(boundary.state)
      const sibling: OpenRouterFixtureAlias = alias === "work" ? "personal" : "work"
      const siblingBefore = atPath(initial, ["accounts", sibling]).value
      const result = boundary.call(caseItem.tool, caseItem.args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.equal(result.ok, true, `${alias} ${caseItem.label}: ${result.error ?? ""}`)
      assert.deepEqual(result.requests, [
        {
          sequence: 1,
          server: serverName(alias),
          account: alias,
          tool: caseItem.tool,
          arguments: cloneForTrace(caseItem.args)
        }
      ])
      assert.equal(result.attempts.length, 1, `${alias} ${caseItem.label} records one attempt`)
      assert.equal(result.attempts[0]?.ok, true)
      assert.equal(result.effects.length, 1, `${alias} ${caseItem.label} records one effect`)
      const expected = openRouterExpectedEffect(alias, caseItem.expectedKey)
      assert.deepEqual(effectProblems(result.effects, initial, boundary.state, expected), [], `${alias} ${caseItem.label}`)
      assertMatch(result.output, expectedResultFor(alias, caseItem.expectedKey), `${alias} ${caseItem.label} result`)
      assertMatch(atPath(boundary.state, ["accounts", sibling]).value, siblingBefore, `${alias} ${caseItem.label} sibling isolation`)
      const beforeAccount = atPath(initial, ["accounts", alias]).value as Record<string, unknown>
      const afterAccount = atPath(boundary.state, ["accounts", alias]).value as Record<string, unknown>
      assertMatch(afterAccount, expected.state.after, `${alias} ${caseItem.label} complete account state`)
      assert.equal(afterAccount["total_credits"], beforeAccount["total_credits"], `${alias} ${caseItem.label} credits unchanged`)
      const expectedBefore = expected.state.before as Record<string, unknown>
      const expectedAfter = expected.state.after as Record<string, unknown>
      assert.equal(
        Number(afterAccount["total_usage"]) - Number(beforeAccount["total_usage"]),
        Number(expectedAfter["total_usage"]) - Number(expectedBefore["total_usage"]),
        `${alias} ${caseItem.label} credit delta`
      )
      const observedEffect = result.effects[0]
      assert.deepEqual(
        (observedEffect?.detail as { readonly arguments?: unknown } | undefined)?.arguments,
        caseItem.args,
        `${alias} ${caseItem.label} preserves caller arguments`
      )
      const records = [
        ...(afterAccount["generations"] as Record<string, unknown>[]),
        ...(afterAccount["videos"] as Record<string, unknown>[]),
        ...(afterAccount["batches"] as Record<string, unknown>[]),
        ...(afterAccount["feedback"] as Record<string, unknown>[])
      ]
      const created = records.find((record) => record["tool"] === caseItem.tool)
      assert.deepEqual(created?.["request"], caseItem.args, `${alias} ${caseItem.label} stores caller values`)
    }
  }
})

test("the fixture adapter drives every read MCP tool with complete independent answers and ordered attempts on both aliases", () => {
  const responses = referenceResponses()
  const ordered: { readonly server: string; readonly account: string; readonly tool: string; readonly arguments: unknown }[] = []
  for (const alias of [...OPENROUTER_FIXTURE_ALIASES].sort()) {
    for (const tool of [...READ_RAW_TOOLS].sort()) {
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const args = structuredClone(openRouterRawArguments(alias)[tool] ?? {}) as Record<string, unknown>
      const boundary = new AdapterBoundary({ state })
      const result = boundary.call(tool, args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.equal(result.ok, true, `${alias} ${tool}: ${result.error ?? ""}`)
      assert.deepEqual(
        result.requests,
        [{ sequence: 1, server: serverName(alias), account: alias, tool, arguments: cloneForTrace(args) }],
        `${alias} ${tool} exact request`
      )
      assert.equal(result.attempts.length, 1, `${alias} ${tool} exact attempt count`)
      assert.deepEqual(result.effects, [], `${alias} ${tool} records no effect`)
      assertMatch(state, before, `${alias} ${tool} leaves complete state unchanged`)
      assertMatch(result.output, responses[alias]?.[tool], `${alias} ${tool} complete answer`)
      ordered.push({ server: serverName(alias), account: alias, tool, arguments: cloneForTrace(args) })
    }
  }
  const orderedBoundary = new AdapterBoundary()
  for (const alias of [...OPENROUTER_FIXTURE_ALIASES].sort()) {
    for (const tool of [...READ_RAW_TOOLS].sort()) {
      const args = structuredClone(openRouterRawArguments(alias)[tool] ?? {}) as Record<string, unknown>
      const result = orderedBoundary.call(tool, args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.equal(result.ok, true, `${alias} ${tool} ordered read`)
    }
  }
  assert.deepEqual(requestProblems(orderedBoundary.requests, ordered), [])
  assert.equal(orderedBoundary.attempts.length, ordered.length)
  assert.deepEqual(orderedBoundary.effects, [])
  assert.equal(orderedBoundary.state["accounts"] !== undefined, true)

  for (const tool of ["get-batch", "get-generation", "get-video"] as const) {
    const state = createOpenRouterFixtureState()
    const before = structuredClone(state)
    const boundary = new AdapterBoundary({ state })
    const workArgs = structuredClone(openRouterRawArguments("work")[tool] ?? {}) as Record<string, unknown>
    const result = boundary.call(tool, workArgs, { account: "personal", callAccount: "personal", contextAccount: "personal" })
    const id =
      tool === "get-batch"
        ? String(workArgs["batch_id"] ?? workArgs["id"])
        : tool === "get-video"
          ? String(workArgs["id"] ?? workArgs["job_id"])
          : String(workArgs["id"])
    const detail =
      tool === "get-batch"
        ? `get-batch.id ${JSON.stringify(id)} is not a batch owned by account personal`
        : tool === "get-video"
          ? `get-video.id ${JSON.stringify(id)} is not a video job owned by account personal`
          : `get-generation.id ${JSON.stringify(id)} is not a generation owned by account personal`
    assert.deepEqual(
      refusalProblems(
        result,
        before,
        { server: serverName("personal"), account: "personal", tool, arguments: cloneStrict(workArgs) },
        detail
      ),
      [],
      `personal ${tool} refused read complete refusal`
    )
    assertMatch(state, before, `personal ${tool} refused read leaves state unchanged`)
  }
})

test("the fixture adapter rejects malformed calls, foreign servers, wrong accounts, invalid payloads and extra arguments before mutation", () => {
  for (const caseItem of MUTATION_CASES) {
    const state = createOpenRouterFixtureState()
    const before = structuredClone(state)
    const extraArgs = { ...caseItem.args, __undeclared_argument: "sentinel" }
    const extraBoundary = new AdapterBoundary({ state })
    const extra = extraBoundary.call(caseItem.tool, caseItem.args, { rawArguments: extraArgs })
    assert.deepEqual(
      refusalProblems(
        extra,
        before,
        { server: serverName("work"), account: "work", tool: caseItem.tool, arguments: cloneStrict(extraArgs) },
        `invalid ${caseItem.tool} fixture request: __undeclared_argument is not a declared argument`
      ),
      [],
      `${caseItem.label} extra argument complete refusal`
    )
    assertMatch(state, before, `${caseItem.label} extra argument state`)

    const foreignState = createOpenRouterFixtureState()
    const foreignBefore = structuredClone(foreignState)
    const foreign = attemptAdapter(caseItem.tool, caseItem.args, { state: foreignState, server: "openrouter-foreign" })
    assert.deepEqual(
      refusalProblems(
        foreign,
        foreignBefore,
        { server: "openrouter-foreign", account: "work", tool: caseItem.tool, arguments: cloneStrict(caseItem.args) },
        `fixture server "openrouter-foreign" does not match account work (openrouter-work)`
      ),
      [],
      `${caseItem.label} foreign server complete refusal`
    )

    const pairState = createOpenRouterFixtureState()
    const pairBefore = structuredClone(pairState)
    const mismatch = attemptAdapter(caseItem.tool, caseItem.args, {
      state: pairState,
      account: "work",
      callAccount: "personal",
      contextAccount: "work",
      server: "openrouter-personal"
    })
    assert.deepEqual(
      refusalProblems(
        mismatch,
        pairBefore,
        { server: "openrouter-personal", account: "personal", tool: caseItem.tool, arguments: cloneStrict(caseItem.args) },
        "fixture account personal does not match active account work"
      ),
      [],
      `${caseItem.label} account mismatch complete refusal`
    )

    const unknownState = createOpenRouterFixtureState()
    const unknownBefore = structuredClone(unknownState)
    const unknown = attemptAdapter(caseItem.tool, caseItem.args, {
      state: unknownState,
      account: "nobodyhere",
      callAccount: "nobodyhere",
      contextAccount: "nobodyhere",
      server: "openrouter-nobodyhere"
    })
    assert.deepEqual(
      refusalProblems(
        unknown,
        unknownBefore,
        { server: "openrouter-nobodyhere", account: "nobodyhere", tool: caseItem.tool, arguments: cloneStrict(caseItem.args) },
        'fixture account "nobodyhere" is not one of work, personal'
      ),
      [],
      `${caseItem.label} unknown account complete refusal`
    )

    const missingState = createOpenRouterFixtureState()
    const missingBefore = structuredClone(missingState)
    const missing = attemptAdapter(caseItem.tool, caseItem.args, {
      state: missingState,
      callAccount: undefined,
      contextAccount: undefined,
      server: "openrouter-work"
    })
    assert.deepEqual(
      refusalProblems(
        missing,
        missingBefore,
        { server: "openrouter-work", tool: caseItem.tool, arguments: cloneStrict(caseItem.args) },
        "the fixture call names no account or active account"
      ),
      [],
      `${caseItem.label} missing account complete refusal`
    )

    const missingField = structuredClone(caseItem.args) as Record<string, unknown>
    const firstKey = Object.keys(missingField)[0]
    assert.ok(firstKey !== undefined)
    delete missingField[firstKey]
    const missingFieldState = createOpenRouterFixtureState()
    const missingFieldBefore = structuredClone(missingFieldState)
    const missingResult = attemptAdapter(caseItem.tool, missingField, { state: missingFieldState })
    assert.deepEqual(
      refusalProblems(
        missingResult,
        missingFieldBefore,
        {
          server: serverName("work"),
          account: "work",
          tool: caseItem.tool,
          arguments: cloneStrict(missingField)
        },
        `invalid ${caseItem.tool} fixture request: missing required ${firstKey}`
      ),
      [],
      `${caseItem.label} missing ${firstKey} complete refusal`
    )

    const wrongType = { ...structuredClone(caseItem.args), [firstKey]: 42 }
    const malformedState = createOpenRouterFixtureState()
    const malformedBefore = structuredClone(malformedState)
    const malformed = attemptAdapter(caseItem.tool, caseItem.args, {
      state: malformedState,
      rawArguments: wrongType
    })
    assert.deepEqual(
      refusalProblems(
        malformed,
        malformedBefore,
        {
          server: serverName("work"),
          account: "work",
          tool: caseItem.tool,
          arguments: cloneStrict(wrongType)
        },
        `invalid ${caseItem.tool} fixture request: ${caseItem.tool}.${firstKey} must be a string`
      ),
      [],
      `${caseItem.label} wrong ${firstKey} type complete refusal`
    )
  }

  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const tool of RAW_MCP_TOOLS) {
      const args = structuredClone(openRouterRawArguments(alias)[tool] ?? {}) as Record<string, unknown>
      const extraArgs = { ...args, __undeclared_argument: "sentinel" }
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const extra = attemptAdapter(tool, args, {
        state,
        account: alias,
        callAccount: alias,
        contextAccount: alias,
        rawArguments: extraArgs
      })
      assert.deepEqual(
        refusalProblems(
          extra,
          before,
          { server: serverName(alias), account: alias, tool, arguments: cloneStrict(extraArgs) },
          `invalid ${tool} fixture request: __undeclared_argument is not a declared argument`
        ),
        [],
        `${alias} ${tool} extra argument complete refusal`
      )
      assertMatch(state, before, `${alias} ${tool} extra argument state`)
    }
  }

  const unknownState = createOpenRouterFixtureState()
  const unknownBefore = structuredClone(unknownState)
  const unknownTool = attemptAdapter("not-a-declared-tool", {}, { state: unknownState })
  assert.deepEqual(
    refusalProblems(
      unknownTool,
      unknownBefore,
      { server: serverName("work"), account: "work", tool: "not-a-declared-tool", arguments: {} },
      'unknown fixture tool "not-a-declared-tool"'
    ),
    [],
    "unknown tool complete refusal"
  )

  const foreignReadState = createOpenRouterFixtureState()
  const foreignReadBefore = structuredClone(foreignReadState)
  const foreignRead = attemptAdapter("list-models", {}, { state: foreignReadState, server: "openrouter-personal" })
  assert.deepEqual(
    refusalProblems(
      foreignRead,
      foreignReadBefore,
      { server: "openrouter-personal", account: "work", tool: "list-models", arguments: {} },
      'fixture server "openrouter-personal" does not match account work (openrouter-work)'
    ),
    [],
    "foreign read complete refusal"
  )

  const feedbackCases: readonly { readonly account: OpenRouterFixtureAlias; readonly generation: string }[] = [
    { account: "work", generation: "gen-synthetic-seed-personal" },
    { account: "personal", generation: "gen-synthetic-seed-work" },
    { account: "work", generation: "gen-synthetic-missing" }
  ]
  for (const feedbackCase of feedbackCases) {
    const state = createOpenRouterFixtureState()
    const before = structuredClone(state)
    const args = { generation_id: feedbackCase.generation, feedback: "Synthetic wrong-owner feedback." }
    const boundary = new AdapterBoundary({ state })
    const result = boundary.call("send-feedback", args, {
      account: feedbackCase.account,
      callAccount: feedbackCase.account,
      contextAccount: feedbackCase.account
    })
    assert.deepEqual(
      refusalProblems(
        result,
        before,
        { server: serverName(feedbackCase.account), account: feedbackCase.account, tool: "send-feedback", arguments: cloneStrict(args) },
        `send-feedback.generation_id ${JSON.stringify(feedbackCase.generation)} is not a generation owned by account ${feedbackCase.account}`
      ),
      [],
      "wrong-owner feedback complete refusal"
    )
    assertMatch(state, before, "wrong-owner feedback leaves complete state and credit unchanged")
  }

  const garbageBatches: readonly Record<string, unknown>[] = [
    { endpoint: "/v1/chat/completions", model: "synthetic/atlas-1", requests: [{ custom_id: "bad_1", body: { garbage: true } }] },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_2", body: { messages: [{ role: "user", content: 42 }] } }]
    },
    { endpoint: "/v1/responses", model: "synthetic/atlas-1", requests: [{ custom_id: "bad_3", body: { input: [], max_tokens: 10 } }] },
    {
      endpoint: "/v1/messages",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_4", body: { messages: [{ role: "system", content: "Wrong role." }] } }]
    },
    { endpoint: "/v1/embeddings", model: "synthetic/atlas-1", requests: [{ custom_id: "bad_5", body: { input: 42 } }] },
    {
      endpoint: "/v1/audio/speech",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_6", body: { input: "Speech without voice." } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_7", body: { messages: [{ role: "user", content: "Hello" }], n: -1 } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_8", body: { messages: [{ role: "user", content: "Hello" }], tools: false } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_9", body: { messages: [{ role: "user", content: "Hello" }], top_p: null } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_10", body: { messages: [{ role: "user", content: "Hello" }], temperature: 3 } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_11", body: { messages: [{ role: "user", content: "Hello" }], top_k: -1 } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_12", body: { messages: [{ role: "user", content: "Hello" }], stream: "yes" } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_13", body: { messages: [{ role: "user", content: "Hello" }], stop: [] } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_14", body: { messages: [{ role: "user", content: "Hello" }], metadata: null } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_15", body: { messages: [{ role: "user", content: "Hello" }], tools: [] } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_16", body: { messages: [{ role: "user", content: "Hello" }], tool_choice: false } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_17", body: { messages: [{ role: "user", content: "Hello" }], response_format: false } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_18", body: { messages: [{ role: "user", content: "Hello" }], logit_bias: { abc: 1 } } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_19", body: { messages: [{ role: "user", content: "Hello" }], seed: 1.5 } }]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_20", body: { input: "Hello", include: [] } }]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_21", body: { input: "Hello", truncation: "garbage" } }]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_22", body: { input: "Hello", reasoning: { effort: "garbage" } } }]
    },
    {
      endpoint: "/v1/messages",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_23", body: { messages: [{ role: "user", content: "Hello" }], thinking: false } }]
    },
    {
      endpoint: "/v1/embeddings",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_24", body: { input: "Hello", encoding_format: "garbage" } }]
    },
    {
      endpoint: "/v1/audio/speech",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_25", body: { input: "Hello", voice: "alloy", speed: -1 } }]
    },
    {
      endpoint: "/v1/audio/speech",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "bad_26", body: { input: "Hello", voice: "alloy", response_format: "aiff" } }]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        {
          custom_id: "second",
          body: {
            messages: [{ role: "user", content: "Hello" }],
            tools: [{ type: "function", function: { name: "x", parameters: false } }]
          }
        }
      ]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        {
          custom_id: "second",
          body: {
            messages: [{ role: "user", content: "Hello" }],
            response_format: { type: "text", json_schema: false }
          }
        }
      ]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        {
          custom_id: "second",
          body: {
            messages: [{ role: "user", content: "Hello" }],
            tool_choice: { type: "bogus", function: false }
          }
        }
      ]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        { custom_id: "second", body: { messages: [{ role: "user", content: "Hello" }], tools: [{ type: "bogus" }] } }
      ]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        {
          custom_id: "second",
          body: {
            messages: [{ role: "user", content: "Hello" }],
            tools: [{ type: "function", function: { name: "x", parameters: { type: "bogus" } } }]
          }
        }
      ]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        {
          custom_id: "second",
          body: {
            messages: [{ role: "user", content: "Hello" }],
            tools: [{ type: "function", function: { name: "x", parameters: { type: "object", properties: false } } }]
          }
        }
      ]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        {
          custom_id: "second",
          body: {
            messages: [{ role: "user", content: "Hello" }],
            response_format: { type: "json_schema", json_schema: {} }
          }
        }
      ]
    },
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 12000 } },
        {
          custom_id: "second",
          body: {
            messages: [{ role: "user", content: "Hello" }],
            response_format: { type: "json_schema", json_schema: { name: "x", schema: {} } }
          }
        }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { input: "Hello", max_output_tokens: 12000 } },
        { custom_id: "second", body: { input: "Hello", text: { unexpected: true } } }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { input: "Hello", max_output_tokens: 12000 } },
        { custom_id: "second", body: { input: "Hello", text: {} } }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { input: "Hello", max_output_tokens: 12000 } },
        { custom_id: "second", body: { input: "Hello", text: { format: { type: "text", extra: true } } } }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { input: "Hello", max_output_tokens: 12000 } },
        { custom_id: "second", body: { input: "Hello", text: { format: { type: "json_schema", name: "result", schema: { type: "bogus" } } } } }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { input: "Hello", max_output_tokens: 12000 } },
        { custom_id: "second", body: { input: "Hello", conversation: { id: "conv_synthetic", extra: true } } }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { input: "Hello", max_output_tokens: 12000 } },
        { custom_id: "second", body: { input: "Hello", conversation: { id: 42 } } }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [
        { custom_id: "first", body: { input: "Hello", max_output_tokens: 12000 } },
        { custom_id: "second", body: { input: "Hello", conversation: {} } }
      ]
    }
  ]
  const garbageBatchDetails: readonly string[] = [
    "invalid send-batch fixture request: send-batch.requests[0].body.garbage is not a declared batch body field for /v1/chat/completions",
    "invalid send-batch fixture request: send-batch.requests[0].body.messages[0].content must be a string",
    "invalid send-batch fixture request: send-batch.requests[0].body must use max_output_tokens for /v1/responses",
    "invalid send-batch fixture request: send-batch.requests[0].body.messages[0].role must be one of user, assistant",
    "invalid send-batch fixture request: send-batch.requests[0].body.input must be a non-empty string or list",
    "invalid send-batch fixture request: send-batch.requests[0].body.input and voice are required for /v1/audio/speech",
    "invalid send-batch fixture request: send-batch.requests[0].body.n must be at least 1",
    "invalid send-batch fixture request: send-batch.requests[0].body.tools must be an array of tool objects",
    "invalid send-batch fixture request: send-batch.requests[0].body.top_p must be a finite number",
    "invalid send-batch fixture request: send-batch.requests[0].body.temperature must be between 0 and 2",
    "invalid send-batch fixture request: send-batch.requests[0].body.top_k must be at least 0",
    "invalid send-batch fixture request: send-batch.requests[0].body.stream must be a boolean",
    "invalid send-batch fixture request: send-batch.requests[0].body.stop needs at least 1 entries",
    "invalid send-batch fixture request: send-batch.requests[0].body.metadata must be an object",
    "invalid send-batch fixture request: send-batch.requests[0].body.tools needs at least one tool",
    "invalid send-batch fixture request: send-batch.requests[0].body.tool_choice must be a tool choice string or object",
    "invalid send-batch fixture request: send-batch.requests[0].body.response_format must be an object",
    'invalid send-batch fixture request: send-batch.requests[0].body.logit_bias token key "abc" is not an integer',
    "invalid send-batch fixture request: send-batch.requests[0].body.seed must be a whole number",
    "invalid send-batch fixture request: send-batch.requests[0].body.include needs at least 1 entries",
    "invalid send-batch fixture request: send-batch.requests[0].body.truncation is not one of auto, disabled",
    "invalid send-batch fixture request: send-batch.requests[0].body.reasoning.effort is not one of max, xhigh, high, medium, low, minimal, none",
    "invalid send-batch fixture request: send-batch.requests[0].body.thinking must be an object",
    "invalid send-batch fixture request: send-batch.requests[0].body.encoding_format is not one of float, base64",
    "invalid send-batch fixture request: send-batch.requests[0].body.speed must be between 0.25 and 4",
    "invalid send-batch fixture request: send-batch.requests[0].body.response_format is not one of mp3, opus, aac, flac, wav, pcm",
    "invalid send-batch fixture request: send-batch.requests[1].body.tools[0].function.parameters must be a JSON schema object",
    "invalid send-batch fixture request: send-batch.requests[1].body.response_format.json_schema is not a declared field",
    "invalid send-batch fixture request: send-batch.requests[1].body.tool_choice.type must be function for an object tool choice",
    "invalid send-batch fixture request: send-batch.requests[1].body.tools[0].type must be function",
    "invalid send-batch fixture request: send-batch.requests[1].body.tools[0].function.parameters.type must be one of object, array, string, number, integer, boolean, null",
    "invalid send-batch fixture request: send-batch.requests[1].body.tools[0].function.parameters.properties must be an object of JSON schemas",
    "invalid send-batch fixture request: send-batch.requests[1].body.response_format.json_schema.name is required",
    "invalid send-batch fixture request: send-batch.requests[1].body.response_format.json_schema.schema must be a non-empty JSON schema object",
    "invalid send-batch fixture request: send-batch.requests[1].body.text.unexpected is not a declared field",
    "invalid send-batch fixture request: send-batch.requests[1].body.text needs format or verbosity",
    "invalid send-batch fixture request: send-batch.requests[1].body.text.format.extra is not a declared field",
    "invalid send-batch fixture request: send-batch.requests[1].body.text.format.schema.type must be one of object, array, string, number, integer, boolean, null",
    "invalid send-batch fixture request: send-batch.requests[1].body.conversation.extra is not a declared field",
    "invalid send-batch fixture request: send-batch.requests[1].body.conversation.id must be a string",
    "invalid send-batch fixture request: send-batch.requests[1].body.conversation.id is required"
  ]
  assert.equal(garbageBatchDetails.length, garbageBatches.length, "every garbage batch names its exact refusal field")
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const [batchIndex, args] of garbageBatches.entries()) {
      const detail = garbageBatchDetails[batchIndex]
      assert.ok(detail !== undefined)
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const boundary = new AdapterBoundary({ state })
      const result = boundary.call("send-batch", args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.deepEqual(
        refusalProblems(
          result,
          before,
          { server: serverName(alias), account: alias, tool: "send-batch", arguments: cloneStrict(args) },
          detail
        ),
        [],
        `${alias} invalid batch payload ${detail}`
      )
      assertMatch(state, before, "garbage batch leaves complete state and credit unchanged")
      const beforeAccount = atPath(before, ["accounts", alias]).value as Record<string, unknown>
      const afterAccount = atPath(state, ["accounts", alias]).value as Record<string, unknown>
      assert.equal(afterAccount["total_credits"], beforeAccount["total_credits"])
      assert.equal(afterAccount["total_usage"], beforeAccount["total_usage"])
    }
  }

  const invalidAudio: readonly { readonly args: Record<string, unknown>; readonly detail: string }[] = [
    {
      args: { model: "synthetic/atlas-1", audio_base64: "not-base64!!!", format: "wav" },
      detail: "invalid transcribe-audio fixture request: transcribe-audio.audio_base64 is not valid base64"
    },
    {
      args: { model: "synthetic/atlas-1", audio_base64: "====", format: "wav" },
      detail: "invalid transcribe-audio fixture request: transcribe-audio.audio_base64 is not valid base64"
    },
    {
      args: { model: "synthetic/atlas-1", audio_base64: "QUJ", format: "wav" },
      detail: "invalid transcribe-audio fixture request: transcribe-audio.audio_base64 is shorter than 4 characters"
    },
    {
      args: { model: "synthetic/atlas-1", audio_base64: "QUJDRA==", format: "wav", audio_url: "https://example.test/audio.wav" },
      detail: "invalid transcribe-audio fixture request: transcribe-audio takes exactly one of audio_url or audio_base64"
    },
    {
      args: { model: "synthetic/atlas-1", audio_url: "ftp://example.test/audio.wav" },
      detail: "invalid transcribe-audio fixture request: transcribe-audio.audio_url must be an https or data URL"
    }
  ]
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const audioCase of invalidAudio) {
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const boundary = new AdapterBoundary({ state })
      const result = boundary.call("transcribe-audio", audioCase.args, {
        account: alias,
        callAccount: alias,
        contextAccount: alias
      })
      assert.deepEqual(
        refusalProblems(
          result,
          before,
          { server: serverName(alias), account: alias, tool: "transcribe-audio", arguments: cloneStrict(audioCase.args) },
          audioCase.detail
        ),
        [],
        `${alias} invalid audio ${JSON.stringify(audioCase.args)}`
      )
      assertMatch(state, before, "invalid audio leaves complete state and credit unchanged")
    }
  }

  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const model of ["synthetic/missing-image", "not a model slug"]) {
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const args = { model, prompt: "A missing synthetic model." }
      const boundary = new AdapterBoundary({ state })
      const result = boundary.call("generate-image", args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.deepEqual(
        refusalProblems(
          result,
          before,
          { server: serverName(alias), account: alias, tool: "generate-image", arguments: cloneStrict(args) },
          model === "not a model slug"
            ? "invalid generate-image fixture request: generate-image.model is not a model slug"
            : `invalid generate-image fixture request: generate-image.model ${JSON.stringify(model)} is not in the synthetic model catalogue`
        ),
        [],
        `${alias} missing model ${model}`
      )
      assertMatch(state, before, "missing model leaves complete state and credit unchanged")
    }
  }

  const malformedUrlCases: readonly { readonly tool: string; readonly args: Record<string, unknown>; readonly detail: string }[] = [
    {
      tool: "generate-image",
      args: { model: "synthetic/atlas-1", prompt: "Bad reference.", reference_image_urls: ["https://"] },
      detail: "invalid generate-image fixture request: generate-image.reference_image_urls[0] is not a valid https URL"
    },
    {
      tool: "generate-image",
      args: { model: "synthetic/atlas-1", prompt: "Bad reference.", reference_image_urls: ["https:// bad.example.test/image.png"] },
      detail: "invalid generate-image fixture request: generate-image.reference_image_urls[0] must contain no whitespace"
    },
    {
      tool: "generate-image",
      args: { model: "synthetic/atlas-1", prompt: "Bad reference.", reference_image_urls: ["https://example.test:notaport/image.png"] },
      detail: "invalid generate-image fixture request: generate-image.reference_image_urls[0] is not a valid https URL"
    },
    {
      tool: "generate-image",
      args: { model: "synthetic/atlas-1", prompt: "Bad reference.", reference_image_urls: ["data:"] },
      detail: "invalid generate-image fixture request: generate-image.reference_image_urls[0] is not a valid data URL"
    },
    {
      tool: "generate-image",
      args: { model: "synthetic/atlas-1", prompt: "Bad reference.", reference_image_urls: ["data:text/plain;base64,!!!"] },
      detail: "invalid generate-image fixture request: generate-image.reference_image_urls[0] data URL has invalid base64 payload"
    },
    {
      tool: "generate-image",
      args: { model: "synthetic/atlas-1", prompt: "Bad reference.", reference_image_urls: ["http://example.test/image.png"] },
      detail: "invalid generate-image fixture request: generate-image.reference_image_urls[0] must be an https or data URL"
    },
    {
      tool: "generate-video",
      args: { model: "synthetic/atlas-1", duration: 4, first_frame_image_url: "https://" },
      detail: "invalid generate-video fixture request: generate-video.first_frame_image_url is not a valid https URL"
    },
    {
      tool: "transcribe-audio",
      args: { model: "synthetic/atlas-1", audio_url: "ftp://example.test/audio.wav" },
      detail: "invalid transcribe-audio fixture request: transcribe-audio.audio_url must be an https or data URL"
    }
  ]
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const urlCase of malformedUrlCases) {
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const boundary = new AdapterBoundary({ state })
      const result = boundary.call(urlCase.tool, urlCase.args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.deepEqual(
        refusalProblems(
          result,
          before,
          { server: serverName(alias), account: alias, tool: urlCase.tool, arguments: cloneStrict(urlCase.args) },
          urlCase.detail
        ),
        [],
        `${alias} malformed URL ${urlCase.tool}`
      )
      assertMatch(state, before, `${alias} malformed URL leaves complete state and credit unchanged`)
    }
  }

  const unknownProviderCases: readonly { readonly tool: string; readonly args: Record<string, unknown>; readonly detail: string }[] = [
    {
      tool: "send-message",
      args: {
        model: "synthetic/atlas-1",
        message: "Unknown provider only.",
        max_tokens: 32,
        provider: { only: ["unknown-provider"] }
      },
      detail: 'invalid send-message fixture request: send-message.provider.only[0] "unknown-provider" is not in the synthetic provider catalogue'
    },
    {
      tool: "send-message",
      args: {
        model: "synthetic/atlas-1",
        message: "Unknown provider order.",
        max_tokens: 32,
        provider: { order: ["harbour-fast", "unknown-provider"] }
      },
      detail: 'invalid send-message fixture request: send-message.provider.order[1] "unknown-provider" is not in the synthetic provider catalogue'
    },
    {
      tool: "send-message",
      args: {
        model: "synthetic/atlas-1",
        message: "Unknown provider ignore.",
        max_tokens: 32,
        provider: { ignore: ["unknown-provider"] }
      },
      detail: 'invalid send-message fixture request: send-message.provider.ignore[0] "unknown-provider" is not in the synthetic provider catalogue'
    },
    {
      tool: "send-decision",
      args: {
        model: "synthetic/atlas-1",
        state: "Unknown provider decision.",
        questions: { raw: { type: "noul", instructions: "Is this synthetic?" } },
        provider: { only: ["unknown-provider"] }
      },
      detail: 'invalid send-decision fixture request: send-decision.provider.only[0] "unknown-provider" is not in the synthetic provider catalogue'
    },
    {
      tool: "send-batch",
      args: {
        endpoint: "/v1/chat/completions",
        model: "synthetic/atlas-1",
        requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 16 } }],
        provider_only: ["unknown-provider"]
      },
      detail: 'invalid send-batch fixture request: send-batch.provider_only[0] "unknown-provider" is not in the synthetic provider catalogue'
    }
  ]
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const providerCase of unknownProviderCases) {
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const boundary = new AdapterBoundary({ state })
      const result = boundary.call(providerCase.tool, providerCase.args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.deepEqual(
        refusalProblems(
          result,
          before,
          { server: serverName(alias), account: alias, tool: providerCase.tool, arguments: cloneStrict(providerCase.args) },
          providerCase.detail
        ),
        [],
        `${alias} unknown routing provider ${providerCase.tool}`
      )
      assertMatch(state, before, `${alias} unknown routing provider leaves complete state and credit unchanged`)
    }
  }

  const undeclaredBatchBodies: readonly Record<string, unknown>[] = [
    {
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      requests: [
        {
          custom_id: "req_1",
          body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 16, undeclared_field: true }
        }
      ]
    },
    {
      endpoint: "/v1/responses",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "req_1", body: { input: "Hello", undeclared_field: true } }]
    },
    {
      endpoint: "/v1/messages",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }], undeclared_field: true } }]
    },
    {
      endpoint: "/v1/embeddings",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "req_1", body: { input: "Hello", undeclared_field: true } }]
    },
    {
      endpoint: "/v1/audio/speech",
      model: "synthetic/atlas-1",
      requests: [{ custom_id: "req_1", body: { input: "Hello", voice: "alloy", undeclared_field: true } }]
    }
  ]
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    for (const args of undeclaredBatchBodies) {
      const state = createOpenRouterFixtureState()
      const before = structuredClone(state)
      const boundary = new AdapterBoundary({ state })
      const result = boundary.call("send-batch", args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.deepEqual(
        refusalProblems(
          result,
          before,
          { server: serverName(alias), account: alias, tool: "send-batch", arguments: cloneStrict(args) },
          `invalid send-batch fixture request: send-batch.requests[0].body.undeclared_field is not a declared batch body field for ${String(args["endpoint"])}`
        ),
        [],
        `${alias} undeclared batch field ${String(args["endpoint"])}`
      )
      assertMatch(state, before, `${alias} undeclared batch field leaves complete state and credit unchanged`)
    }
  }

  const traceState = createOpenRouterFixtureState()
  const traceInitial = structuredClone(traceState)
  const traceBoundary = new AdapterBoundary({ state: traceState })
  const refusedBeforeArgs = {
    ...structuredClone(REFERENCE.inputs["plan_image"]),
    aspect_ratio: null,
    __undeclared_argument: "sentinel"
  }
  const refusedBefore = traceBoundary.call("generate-image", refusedBeforeArgs, { rawArguments: refusedBeforeArgs })
  assert.deepEqual(
    refusalProblems(
      refusedBefore,
      traceInitial,
      {
        server: serverName("work"),
        account: "work",
        tool: "generate-image",
        arguments: cloneStrict(refusedBeforeArgs)
      },
      "invalid generate-image fixture request: __undeclared_argument is not a declared argument; generate-image.aspect_ratio must be a string"
    ),
    [],
    "refusal before success complete boundary record"
  )
  const okayArgs = structuredClone(REFERENCE.inputs["plan_image"]) as Record<string, unknown>
  const okay = traceBoundary.call("generate-image", okayArgs, { rawArguments: okayArgs })
  assert.equal(okay.ok, true)
  const expectedImage = openRouterExpectedEffect("work", "commit_image")
  const afterWrite = structuredClone(traceState)
  assertMatch(
    afterWrite,
    {
      accounts: {
        work: expectedImage.state.after,
        personal: traceInitial["accounts"] !== undefined ? (traceInitial["accounts"] as Record<string, unknown>)["personal"] : undefined
      }
    },
    "successful write complete state"
  )
  const refusedAfterArgs = {
    ...structuredClone(REFERENCE.inputs["plan_image"]),
    reference_image_urls: ["https://"]
  }
  const refusedAfter = traceBoundary.call("generate-image", refusedAfterArgs, { rawArguments: refusedAfterArgs })
  const refusedAfterDetail = "invalid generate-image fixture request: generate-image.reference_image_urls[0] is not a valid https URL"
  assert.equal(refusedAfter.ok, false, "refusal after applied write")
  assert.equal(refusedAfter.code, FIXTURE_REFUSAL_CODE, "refusal after applied write code")
  assert.equal(refusedAfter.error, fixtureRefusalMessage(refusedAfterDetail), "refusal after applied write exact error")
  assert.equal(refusedAfter.attempts.length, 3, "refusal after applied write keeps ordered attempts")
  const failedAttempt = refusedAfter.attempts[2]
  assert.ok(failedAttempt !== undefined)
  assert.equal(failedAttempt.ok, false)
  assert.equal(failedAttempt.code, FIXTURE_REFUSAL_CODE, "failed attempt code")
  assert.equal(failedAttempt.error, fixtureRefusalMessage(refusedAfterDetail), "failed attempt exact error")
  assert.deepEqual(failedAttempt.effects, [], "refusal after applied write records no new effect")
  assertMatch(failedAttempt.before, afterWrite, "refused attempt before state is the applied write state")
  assertMatch(failedAttempt.after, afterWrite, "refused attempt after state is the applied write state")
  assertMatch(
    failedAttempt.request,
    {
      sequence: 3,
      server: serverName("work"),
      account: "work",
      tool: "generate-image",
      arguments: cloneStrict(refusedAfterArgs)
    },
    "refusal after applied write exact request"
  )
  assert.deepEqual(traceBoundary.effects, okay.effects, "refusal after applied write adds no effect")
  assertMatch(traceState, afterWrite, "refusals leave the complete state unchanged")
  assert.deepEqual(
    traceBoundary.requests,
    [
      {
        sequence: 1,
        server: serverName("work"),
        account: "work",
        tool: "generate-image",
        arguments: cloneStrict(refusedBeforeArgs)
      },
      {
        sequence: 2,
        server: serverName("work"),
        account: "work",
        tool: "generate-image",
        arguments: cloneStrict(okayArgs)
      },
      {
        sequence: 3,
        server: serverName("work"),
        account: "work",
        tool: "generate-image",
        arguments: cloneStrict(refusedAfterArgs)
      }
    ],
    "full ordered boundary requests include refusal before success, explicit null and extra argument"
  )
  assert.equal(traceBoundary.attempts.length, 3)
  assert.deepEqual(
    traceBoundary.attempts.map((attempt) => ({
      request: attempt.request,
      ok: attempt.ok,
      effects: attempt.effects,
      before: attempt.before,
      after: attempt.after
    })),
    [
      {
        request: traceBoundary.requests[0],
        ok: false,
        effects: [],
        before: traceInitial,
        after: traceInitial
      },
      {
        request: traceBoundary.requests[1],
        ok: true,
        effects: okay.effects,
        before: traceInitial,
        after: afterWrite
      },
      {
        request: traceBoundary.requests[2],
        ok: false,
        effects: [],
        before: afterWrite,
        after: afterWrite
      }
    ],
    "complete ordered attempt records"
  )
  assert.ok(traceBoundary.attempts.every((attempt) => typeof attempt.error === "string" ? attempt.error.length > 0 : attempt.ok))
  assert.equal(JSON.stringify(traceBoundary.requests[0]?.arguments).includes("null"), true, "explicit null is preserved in the trace")
  assert.equal(JSON.stringify(traceBoundary.requests[0]?.arguments).includes("__undeclared_argument"), true, "the refused extra argument is preserved in the trace")

})

test("strict closed batch nested fields accept valid definitions and refuse invalid nested fields without charge on both aliases", () => {
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    const validBodies: readonly { readonly endpoint: string; readonly body: Record<string, unknown> }[] = [
      {
        endpoint: "/v1/chat/completions",
        body: {
          messages: [{ role: "user", content: "Hello" }],
          tools: [{ type: "function", function: { name: "x", description: "Synthetic tool.", parameters: { type: "object" }, strict: true } }]
        }
      },
      {
        endpoint: "/v1/chat/completions",
        body: {
          messages: [{ role: "user", content: "Hello" }],
          tools: [
            {
              type: "function",
              name: "flat",
              description: "Synthetic flat tool.",
              parameters: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] },
              strict: false
            }
          ]
        }
      },
      {
        endpoint: "/v1/chat/completions",
        body: {
          messages: [{ role: "user", content: "Hello" }],
          response_format: {
            type: "json_schema",
            json_schema: { name: "result", description: "Synthetic result.", schema: { type: "object" }, strict: true }
          }
        }
      },
      {
        endpoint: "/v1/chat/completions",
        body: {
          messages: [{ role: "user", content: "Hello" }],
          tool_choice: { type: "function", function: { name: "x" } }
        }
      },
      {
        endpoint: "/v1/responses",
        body: {
          input: "Hello",
          text: { format: { type: "text" }, verbosity: "medium" },
          conversation: { id: "conv_synthetic" }
        }
      },
      {
        endpoint: "/v1/responses",
        body: {
          input: "Hello",
          text: {
            format: {
              type: "json_schema",
              name: "result",
              description: "Synthetic result.",
              schema: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] },
              strict: true
            }
          },
          conversation: "conv_synthetic"
        }
      }
    ]
    for (const valid of validBodies) {
      const args = {
        endpoint: valid.endpoint,
        model: "synthetic/atlas-1",
        requests: [{ custom_id: "valid", body: valid.body }]
      }
      const boundary = new AdapterBoundary({ state: createOpenRouterFixtureState() })
      const result = boundary.call("send-batch", args, { account: alias, callAccount: alias, contextAccount: alias })
      assert.equal(result.ok, true, `${alias} valid nested ${valid.endpoint} batch body: ${result.error ?? ""}`)
      assert.equal(result.effects.length, 1, `${alias} valid nested ${valid.endpoint} batch body effect`)
    }
  }
})

test("counted provider boundary preserves null tool input without normalising to an object", async () => {
  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    const standIn = new CountedStandIn()
    standIn.run(alias, "list-models", null)
    assert.equal(standIn.calls.length, 1)
    assert.equal(standIn.calls[0]?.input, null, `${alias} counted provider null input`)

    const observed: unknown[] = []
    const executors = countedExecutors(
      {
        run(_account, _tool, input) {
          observed.push(input)
          return { output: { data: {} } }
        }
      },
      [alias]
    )
    const executor = executors.find((item) => item.id === `${serverName(alias)}_list-models`)
    assert.ok(executor !== undefined)
    await executor.execute(null, {})
    assert.equal(observed.length, 1)
    assert.equal(observed[0], null, `${alias} counted executor preserves null`)
  }
})

function cloneStrict(value: unknown): unknown {
  return structuredClone(value)
}

test("the packed plugin plans, declines, approves, replays and restarts every action pair with fresh correctly scoped permissions", async () => {
  const packedEntry = packed()
  assert.match(packedSha256, /^[0-9a-f]{64}$/)
  for (const action of manifest.actions) {
    const caseDir = mkdtempSync(join(scratch, `${action.preview}-`))
    const dataHome = join(caseDir, "data")
    const statePath = join(caseDir, "provider-state.json")
    const trace: BoundaryEvent[] = []
    const double = new FixtureProviderDouble({
      statePath,
      observe: (event) => {
        trace.push({ ...event, sequence: trace.length + 1 })
      }
    })
    const initial = double.snapshot()
    const permissionLog: PermissionEvent[] = []
    let allow = true
    let planId = ""
    let committed: Record<string, unknown> = {}
    const plugin = await registeredPacked(packedEntry, double, {
      access: "ask-changes",
      dataHome,
      permission: (assertion) => {
        const declined = assertion.action === `openrouter.${action.commit}` && !allow
        const event: PermissionEvent = {
          kind: "permission",
          sequence: trace.length + 1,
          action: assertion.action,
          resources: [...assertion.resources],
          decision: declined ? "deny" : "allow"
        }
        permissionLog.push(event)
        trace.push(event)
        if (declined) throw new Error("the person declined this change")
      }
    })
    try {
      const input = structuredClone(REFERENCE.inputs[action.preview]) as Record<string, unknown>
      const preview = await plugin.call(action.preview, { account: "work", ...input })
      assert.equal(preview["method"], action.commit)
      planId = String(preview["planId"])
      assert.match(planId, /^[A-Za-z0-9_-]{10,}$/)
      assert.equal(double.attempts.length, 0, `${action.preview} planning attempts`)
      assert.deepEqual(double.effects, [], `${action.preview} planning effects`)
      assertMatch(double.snapshot(), initial, `${action.preview} planning state`)
      const previewOutput = preview["output"] as Record<string, unknown>
      assertMatch(previewOutput["request"], input, `${action.preview} exact request`)
      assert.equal((preview["cost"] as Record<string, unknown>)["kind"], "unknown")
      assert.deepEqual(
        permissionLog.map((event) => [event.action, event.resources, event.decision]),
        [[`openrouter.${action.preview}`, ["work:*"], "allow"]],
        `${action.preview} planning permission`
      )

      allow = false
      const declined = await refusalOf(() => plugin.call(action.commit, { planId }))
      assert.equal(declined.code, "PERMISSION_DENIED", action.commit)
      assert.equal(double.attempts.length, 0, `${action.commit} decline attempts`)
      assert.deepEqual(double.effects, [], `${action.commit} decline effects`)
      assertMatch(double.snapshot(), initial, `${action.commit} decline state`)
      const tool = MUTATING_TOOLS[manifest.actions.indexOf(action)]
      assert.ok(tool !== undefined)
      const commitResource = `work:${tool}`
      const afterDeclinePermissions = permissionLog.filter((event) => event.action === `openrouter.${action.commit}`)
      assert.deepEqual(
        afterDeclinePermissions.map((event) => [event.resources, event.decision]),
        [[[commitResource], "deny"]],
        `${action.commit} declined permission`
      )
      assert.equal(trace.some((event) => event.kind === "attempt"), false, `${action.commit} decline dispatches nothing`)

      allow = true
      const beforeApproval = permissionLog.length
      committed = await plugin.call(action.commit, { planId })
      const approvalPermissions = permissionLog.slice(beforeApproval)
      assert.deepEqual(
        approvalPermissions.map((event) => [event.action, event.resources, event.decision]),
        [[`openrouter.${action.commit}`, [commitResource], "allow"]],
        `${action.commit} fresh approval permission`
      )
      assert.deepEqual(approvalProblems(trace, `openrouter.${action.commit}`, [commitResource]), [])
      assert.equal(double.attempts.length, 1, `${action.commit} approval attempts`)
      const expectedRequest = { server: serverName("work"), account: "work", tool, arguments: cloneForTrace(input) }
      assertMatch(double.attempts[0]?.request, expectedRequest, `${action.commit} exact vendor request`)
      assert.equal(double.effects.length, 1, `${action.commit} approval effects`)
      const expected = openRouterExpectedEffect("work", action.commit)
      assert.deepEqual(effectProblems(double.effects, initial, double.snapshot(), expected), [], `${action.commit} exact effect and state`)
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
      assert.equal(double.attempts.length, 1, `${action.commit} replay attempts`)
      assert.equal(double.effects.length, 1, `${action.commit} replay effects`)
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
      assert.equal(restartedDouble.attempts.length, 0, `${action.commit} restart replay attempts`)
      assert.equal(restartedDouble.effects.length, 0, `${action.commit} restart replay effects`)
      assertMatch(restartedDouble.snapshot(), afterDispose, `${action.commit} restart replay state`)
      assert.ok(isRecord(replay))
    } finally {
      await restarted.dispose()
    }
  }
})

test("the packed plugin routes personal plans with fresh scoped approval and exact personal state, sibling isolation and credit delta", async () => {
  const caseDir = mkdtempSync(join(scratch, "account-routing-"))
  const dataHome = join(caseDir, "data")
  const trace: BoundaryEvent[] = []
  const double = new FixtureProviderDouble({
    observe: (event) => {
      trace.push({ ...event, sequence: trace.length + 1 })
    }
  })
  const initial = double.snapshot()
  const workBefore = atPath(initial, ["accounts", "work"]).value
  const personalBefore = atPath(initial, ["accounts", "personal"]).value as Record<string, unknown>
  const permissionLog: PermissionEvent[] = []
  let allow = true
  const plugin = await registeredPacked(packed(), double, {
    access: "ask-changes",
    dataHome,
    permission: (assertion) => {
      const declined = assertion.action === "openrouter.commit_image" && !allow
      const event: PermissionEvent = {
        kind: "permission",
        sequence: trace.length + 1,
        action: assertion.action,
        resources: [...assertion.resources],
        decision: declined ? "deny" : "allow"
      }
      permissionLog.push(event)
      trace.push(event)
      if (declined) throw new Error("the person declined this change")
    }
  })
  try {
    const input = structuredClone(REFERENCE.inputs["plan_image"]) as Record<string, unknown>
    const preview = await plugin.call("plan_image", { account: "personal", ...input })
    const planId = String(preview["planId"])
    assert.equal((preview["output"] as Record<string, unknown>)["account"], "personal")
    assert.equal(double.attempts.length, 0)
    assertMatch(double.snapshot(), initial, "personal planning leaves state unchanged")
    assert.deepEqual(
      permissionLog.map((event) => [event.action, event.resources, event.decision]),
      [["openrouter.plan_image", ["personal:*"], "allow"]],
      "personal planning permission"
    )

    allow = false
    const declined = await refusalOf(() => plugin.call("commit_image", { planId }))
    assert.equal(declined.code, "PERMISSION_DENIED")
    assert.equal(double.attempts.length, 0, "declined personal commit dispatches nothing")
    assert.equal(double.effects.length, 0)
    assertMatch(double.snapshot(), initial, "declined personal commit leaves state unchanged")
    assert.deepEqual(
      permissionLog.filter((event) => event.action === "openrouter.commit_image").map((event) => [event.resources, event.decision]),
      [[["personal:generate-image"], "deny"]],
      "personal decline scoped permission"
    )

    allow = true
    const beforeApproval = permissionLog.length
    const committed = await plugin.call("commit_image", { planId })
    assert.deepEqual(
      permissionLog.slice(beforeApproval).map((event) => [event.action, event.resources, event.decision]),
      [["openrouter.commit_image", ["personal:generate-image"], "allow"]],
      "personal fresh approval permission"
    )
    assert.deepEqual(approvalProblems(trace, "openrouter.commit_image", ["personal:generate-image"]), [])
    assert.equal(double.attempts.length, 1)
    assertMatch(
      double.attempts[0]?.request,
      { account: "personal", server: serverName("personal"), tool: "generate-image", arguments: cloneForTrace(input) },
      "personal exact routed request"
    )
    assert.equal(double.effects.length, 1)
    const expected = openRouterExpectedEffect("personal", "commit_image")
    assert.deepEqual(effectProblems(double.effects, initial, double.snapshot(), expected), [])
    assertMatch(atPath(double.snapshot(), ["accounts", "work"]).value, workBefore, "personal commit leaves work untouched")
    const personalAfter = atPath(double.snapshot(), ["accounts", "personal"]).value as Record<string, unknown>
    assertMatch(personalAfter, expected.state.after, "personal commit complete personal account state")
    assert.equal(personalAfter["total_credits"], personalBefore["total_credits"])
    assert.equal(
      Number((Number(personalAfter["total_usage"]) - Number(personalBefore["total_usage"])).toFixed(6)),
      0.04
    )
    const expectedOutput = {
      ...(EXPECTED_PLUGIN_OUTPUT["commit_image"] ?? {}),
      account: "personal",
      id: "gen-synthetic-personal-image-1",
      generation_id: "gen-synthetic-personal-image-1",
      usage: {
        status: "measured",
        currency: "USD",
        usd_micros: 40000,
        source: "provider answer total_cost for generate-image",
        detail: "Provider-reported cost for this call; reconcile with get-generation, get-batch or get-video when available."
      }
    }
    assertMatch(committed["output"], expectedOutput, "personal committed result")
    const afterPersonal = double.snapshot()
    const replay = await plugin.call("commit_image", { planId })
    assertMatch(replay, committed, "personal replay result")
    assert.equal(double.attempts.length, 1, "personal replay makes no second attempt")
    assert.equal(double.effects.length, 1, "personal replay makes no second effect")
    assertMatch(double.snapshot(), afterPersonal, "personal replay leaves state unchanged")

    const workPreview = await plugin.call("plan_image", { account: "work", ...structuredClone(REFERENCE.inputs["plan_image"]) })
    const workPlanId = String(workPreview["planId"])
    const wrongAccount = await refusalOf(() => plugin.call("commit_image", { planId: workPlanId, account: "personal" }))
    assert.equal(wrongAccount.code, "PLAN_INVALID")
    assert.equal(double.attempts.length, 1, "wrong account commit makes no second attempt")
    assert.equal(double.effects.length, 1, "wrong account commit makes no second effect")
    assertMatch(double.snapshot(), afterPersonal, "wrong account commit leaves state unchanged")
    const unknownAlias = await refusalOf(() => plugin.call("plan_image", { account: "nobody", ...structuredClone(REFERENCE.inputs["plan_image"]) }))
    assert.ok(unknownAlias.code === "ACCOUNT_UNKNOWN" || unknownAlias.code === "INPUT_INVALID", unknownAlias.code)
    assert.equal(double.attempts.length, 1, "unknown alias makes no provider attempt")
  } finally {
    await plugin.dispose()
  }
})

test("registered reads, status, probe and raw mutating routes use the injected factory callback and exact ordered attempts", async () => {
  const double = new FixtureProviderDouble()
  const initial = double.snapshot()
  const { runtime, allowance } = fixtureRuntime(double)
  const fixtureProfiles = Object.fromEntries(
    REFERENCE.accounts.map((account) => [account.alias, structuredClone(account.profile ?? {})])
  )
  const plugin = await registered(runtime, { mcpGuard: allowance }, { pluginOptions: { accounts: fixtureProfiles, access: "ask-changes" } })
  try {
    const status = await plugin.call("status", {})
    assertMatch(
      status,
      {
        name: "openrouter",
        version: packageVersion,
        host: {
          version: "2.6.7",
          range: "2.6.7",
          tested: [],
          note: "OpenCode 2.6.7 is the supported target for openrouter, and has not been recorded as tested yet."
        },
        state: "ready",
        accounts: [
          { alias: "work", state: "ready" },
          { alias: "personal", state: "ready" }
        ],
        unguardedAgents: [],
        nextStep: null
      },
      "complete status answer"
    )
    assert.equal(double.attempts.length, 0)
    for (const alias of OPENROUTER_FIXTURE_ALIASES) {
      const probe = await plugin.call("probe", { account: alias, source: "credits" })
      assertMatch(
        probe,
        {
          source: "credits",
          account: alias,
          owner: { id: `mcp:${serverName(alias)}`, label: `OpenRouter (${alias})`, verified: false },
          trust: "untrusted"
        },
        `${alias} probe`
      )
    }
    const orderedReads: { readonly server: string; readonly account: string; readonly tool: string; readonly arguments: unknown }[] = []
    const methodTools: Readonly<Record<string, string>> = {
      models: "list-models",
      providers: "list-providers",
      keys: "get-current-key",
      presets: "list-presets",
      batches: "list-batches",
      credits: "get-credits"
    }
    for (const method of ["models", "providers", "keys", "presets", "batches", "credits"]) {
      for (const alias of OPENROUTER_FIXTURE_ALIASES) {
        const answer = await plugin.call(method, { source: method, account: alias })
        assert.equal(answer["account"], alias, `${method} on ${alias}`)
        assert.equal(answer["trust"], "untrusted", `${method} on ${alias}`)
        const answerRecord = answer as Record<string, unknown>
        const asOf = answerRecord["asOf"]
        assert.equal(typeof asOf, "string", `${method} on ${alias} asOf`)
        assert.equal(Number.isNaN(Date.parse(String(asOf))), false, `${method} on ${alias} asOf timestamp`)
        const { asOf: _asOf, ...withoutTime } = answerRecord
        void _asOf
        assertMatch(withoutTime, { account: alias, data: expectedSourceData(method, alias), trust: "untrusted" }, `${method} on ${alias} complete snapshot`)
        const tool = methodTools[method]
        assert.ok(tool !== undefined)
        orderedReads.push({ server: serverName(alias), account: alias, tool, arguments: {} })
      }
    }
    assert.deepEqual(
      requestProblems(
        double.attempts.map((attempt, index) => ({ sequence: index + 1, ...attempt.request })),
        orderedReads
      ),
      []
    )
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
        const actionEntry = manifest.actions.find((item) => MUTATING_TOOLS[manifest.actions.indexOf(item)] === tool)
        assert.equal(allowance.routeFor(tool)?.plan, actionEntry?.preview)
        assert.equal(allowance.routeFor(tool)?.commit, actionEntry?.commit)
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

test("registered raw MCP dispatch passes connected fresh scoped permissions, complete answers and exact state on both aliases", async () => {
  const fixtureProfiles = Object.fromEntries(
    REFERENCE.accounts.map((account) => [account.alias, structuredClone(account.profile ?? {})])
  )
  for (const alias of [...OPENROUTER_FIXTURE_ALIASES].sort()) {
    for (const tool of MUTATING_RAW_TOOLS) {
      const trace: BoundaryEvent[] = []
      const double = new FixtureProviderDouble({
        observe: (event) => {
          trace.push({ ...event, sequence: trace.length + 1 })
        }
      })
      const initial = double.snapshot()
      const action = toolAction(serverName(alias), tool)
      const args = structuredClone(openRouterRawArguments(alias)[tool] ?? {}) as Record<string, unknown>
      const hostTools: HostRawTool[] = [
        {
          id: action,
          name: tool,
          async execute(input: unknown) {
            return double.run(alias, tool, input)
          }
        }
      ]
      const permissionLog: PermissionEvent[] = []
      let allow = true
      const { runtime, allowance } = fixtureRuntime(double)
      const plugin = await registered(runtime, { mcpGuard: allowance }, {
        pluginOptions: { accounts: fixtureProfiles, access: "ask-changes" },
        hostTools,
        permission: (assertion) => {
          const declined = assertion.action === action && !allow
          const event: PermissionEvent = {
            kind: "permission",
            sequence: trace.length + 1,
            action: assertion.action,
            resources: [...assertion.resources],
            decision: declined ? "deny" : "allow"
          }
          permissionLog.push(event)
          trace.push(event)
          if (declined) throw new Error("the person declined this raw MCP call")
        }
      })
      try {
        const guarded = hostTools[0]
        assert.ok(guarded !== undefined, `${alias} ${tool} host tool present`)
        const event = {
          sessionID: "ses_register",
          agent: "build",
          action,
          resources: ["*"],
          effect: "allow" as const,
          metadata: { input: cloneForTrace(args) } as Record<string, unknown>,
          source: { type: "tool" as const, messageID: "msg_guard", id: "call_direct" }
        }
        await plugin.evaluate(event as never)
        assert.equal(event.effect, "ask", `${alias} ${tool} evaluate asks`)
        assert.equal(event.metadata["required"], true, `${alias} ${tool} evaluate marks required`)
        if (COST_MICROS[tool] !== undefined) {
          assert.equal(event.metadata["cost"], "price unknown", `${alias} ${tool} evaluate discloses unknown price`)
        }
        assert.equal(plugin.assertions.filter((assertion) => assertion.action === action).length, 0, `${alias} ${tool} evaluate does not dispatch`)

        const callContext = {
          sessionID: "ses_register",
          agent: "build",
          messageID: "msg_raw",
          id: "call_raw",
          signal: new AbortController().signal,
          progress: async () => undefined,
          codemode: true
        }
        allow = false
        await assert.rejects(() => guarded.execute(args, callContext))
        assert.equal(double.attempts.length, 0, `${alias} ${tool} declined raw call dispatches nothing`)
        assert.deepEqual(double.effects, [])
        assertMatch(double.snapshot(), initial, `${alias} ${tool} declined raw call leaves state unchanged`)
        assert.deepEqual(
          permissionLog.map((entry) => [entry.action, entry.resources, entry.decision]),
          [[action, ["*"], "deny"]],
          `${alias} ${tool} declined scoped permission`
        )
        assert.equal(trace.some((entry) => entry.kind === "attempt"), false)
        const declinedAssertions = plugin.assertions.filter((assertion) => assertion.action === action)
        assert.equal(declinedAssertions.length, 1)
        assert.deepEqual(declinedAssertions[0]?.resources, ["*"])
        const declinedMetadata = declinedAssertions[0]?.metadata as Record<string, unknown> | undefined
        assert.equal(declinedMetadata?.["required"], true)
        if (COST_MICROS[tool] !== undefined) assert.equal(declinedMetadata?.["cost"], "price unknown")

        allow = true
        const result = await guarded.execute(args, callContext)
        assertMatch(result, { output: expectedResultFor(alias, `mcp:${tool}`) }, `${alias} ${tool} complete raw answer`)
        assert.deepEqual(
          permissionLog.map((entry) => [entry.action, entry.resources, entry.decision]),
          [
            [action, ["*"], "deny"],
            [action, ["*"], "allow"]
          ],
          `${alias} ${tool} fresh scoped approval`
        )
        assert.deepEqual(approvalProblems(trace, action, ["*"]), [])
        assert.equal(double.attempts.length, 1, `${alias} ${tool} one dispatched raw attempt`)
        assertMatch(
          double.attempts[0]?.request,
          { account: alias, server: serverName(alias), tool, arguments: cloneForTrace(args) },
          `${alias} ${tool} exact raw request`
        )
        const expected = openRouterExpectedEffect(alias, `mcp:${tool}`)
        assert.deepEqual(effectProblems(double.effects, initial, double.snapshot(), expected), [], `${alias} ${tool} raw effect and complete state`)
        const sibling: OpenRouterFixtureAlias = alias === "work" ? "personal" : "work"
        assertMatch(
          atPath(double.snapshot(), ["accounts", sibling]).value,
          atPath(initial, ["accounts", sibling]).value,
          `${alias} ${tool} raw sibling isolation`
        )
        const beforeAccount = atPath(initial, ["accounts", alias]).value as Record<string, unknown>
        const afterAccount = atPath(double.snapshot(), ["accounts", alias]).value as Record<string, unknown>
        assertMatch(afterAccount, expected.state.after, `${alias} ${tool} complete raw account state`)
        assert.equal(afterAccount["total_credits"], beforeAccount["total_credits"])
        const expectedBefore = expected.state.before as Record<string, unknown>
        const expectedAfter = expected.state.after as Record<string, unknown>
        assert.equal(
          Number(afterAccount["total_usage"]) - Number(beforeAccount["total_usage"]),
          Number(expectedAfter["total_usage"]) - Number(expectedBefore["total_usage"]),
          `${alias} ${tool} raw credit delta`
        )
        const allowedAssertions = plugin.assertions.filter((assertion) => assertion.action === action)
        assert.equal(allowedAssertions.length, 2)
        const allowedMetadata = allowedAssertions[1]?.metadata as Record<string, unknown> | undefined
        assert.equal(allowedMetadata?.["required"], true)
        if (COST_MICROS[tool] !== undefined) assert.equal(allowedMetadata?.["cost"], "price unknown")
      } finally {
        await plugin.dispose()
      }
    }
  }
})

test("provider and registered raw routes preserve null payloads in complete attempted-call traces", async () => {
  for (const alias of [...OPENROUTER_FIXTURE_ALIASES].sort()) {
    const providerDouble = new FixtureProviderDouble()
    const initial = providerDouble.snapshot()
    const runtime = fixtureRuntime(providerDouble).runtime
    await assert.rejects(() => runtime.tools.run(callFor(alias), "generate-image", null as never))
    assert.equal(providerDouble.attempts.length, 1)
    assert.deepEqual(providerDouble.attempts[0]?.request, {
      account: alias,
      server: serverName(alias),
      tool: "generate-image",
      arguments: null
    })
    assert.equal(providerDouble.attempts[0]?.code, FIXTURE_REFUSAL_CODE)
    assert.equal(
      providerDouble.attempts[0]?.error,
      fixtureRefusalMessage("generate-image arguments must be an object")
    )
    assert.equal(providerDouble.attempts[0]?.ok, false)
    assert.deepEqual(providerDouble.attempts[0]?.effects, [])
    assertMatch(providerDouble.attempts[0]?.before, initial, "provider null attempt before")
    assertMatch(providerDouble.attempts[0]?.after, initial, "provider null attempt after")
    assert.deepEqual(providerDouble.effects, [])
    assertMatch(providerDouble.snapshot(), initial, "provider null final snapshot")

    const trace: BoundaryEvent[] = []
    const rawDouble = new FixtureProviderDouble({
      observe: (event) => {
        trace.push({ ...event, sequence: trace.length + 1 })
      }
    })
    const rawInitial = rawDouble.snapshot()
    const action = toolAction(serverName(alias), "generate-image")
    const hostTools: HostRawTool[] = [
      {
        id: action,
        name: "generate-image",
        async execute(input: unknown) {
          return rawDouble.run(alias, "generate-image", input)
        }
      }
    ]
    const fixtureProfiles = Object.fromEntries(
      REFERENCE.accounts.map((account) => [account.alias, structuredClone(account.profile ?? {})])
    )
    const { runtime: rawRuntime, allowance } = fixtureRuntime(rawDouble)
    const plugin = await registered(rawRuntime, { mcpGuard: allowance }, {
      pluginOptions: { accounts: fixtureProfiles, access: "ask-changes" },
      hostTools,
      permission: (assertion) => {
        trace.push({
          kind: "permission",
          sequence: trace.length + 1,
          action: assertion.action,
          resources: [...assertion.resources],
          decision: "allow"
        })
      }
    })
    try {
      const guarded = hostTools[0]
      assert.ok(guarded !== undefined)
      await assert.rejects(() =>
        guarded.execute(null, {
          sessionID: "ses_register",
          agent: "build",
          messageID: "msg_raw",
          id: "call_raw",
          signal: new AbortController().signal,
          progress: async () => undefined,
          codemode: true
        })
      )
      assert.equal(rawDouble.attempts.length, 1)
      assert.deepEqual(rawDouble.attempts[0]?.request, {
        account: alias,
        server: serverName(alias),
        tool: "generate-image",
        arguments: null
      })
      assert.equal(rawDouble.attempts[0]?.code, FIXTURE_REFUSAL_CODE)
      assert.equal(
        rawDouble.attempts[0]?.error,
        fixtureRefusalMessage("generate-image arguments must be an object")
      )
      assert.equal(rawDouble.attempts[0]?.ok, false)
      assert.deepEqual(rawDouble.attempts[0]?.effects, [])
      assertMatch(rawDouble.attempts[0]?.before, rawInitial, "raw null attempt before")
      assertMatch(rawDouble.attempts[0]?.after, rawInitial, "raw null attempt after")
      assert.deepEqual(rawDouble.effects, [])
      assertMatch(rawDouble.snapshot(), rawInitial, "raw null final snapshot")
      assert.deepEqual(
        trace.map((event) => (event.kind === "permission" ? [event.kind, event.action, event.resources, event.decision] : [event.kind, event.account, event.tool, event.arguments])),
        [
          ["permission", action, ["*"], "allow"],
          ["attempt", alias, "generate-image", null]
        ]
      )
      const assertion = plugin.assertions.find((item) => item.action === action)
      assert.ok(assertion !== undefined)
      assert.equal((assertion.metadata as Record<string, unknown> | undefined)?.["required"], true)
      assert.equal((assertion.metadata as Record<string, unknown> | undefined)?.["cost"], "price unknown")
    } finally {
      await plugin.dispose()
    }
  }
})

test("personal mutations prove complete independent state, sibling isolation and exact credit delta", () => {
  for (const caseItem of mutationCasesFor("personal")) {
    const initial = createOpenRouterFixtureState()
    const workBefore = atPath(initial, ["accounts", "work"]).value
    const boundary = new AdapterBoundary({ state: createOpenRouterFixtureState() })
    const result = boundary.call(caseItem.tool, caseItem.args, { account: "personal", callAccount: "personal", contextAccount: "personal" })
    assert.equal(result.ok, true, `${caseItem.label} personal: ${result.error ?? ""}`)
    assert.equal(result.effects.length, 1)
    const effect = result.effects[0]
    const expected = openRouterExpectedEffect("personal", caseItem.expectedKey)
    assert.deepEqual(effectProblems(result.effects, initial, boundary.state, expected), [], `${caseItem.label} personal effect and full state`)
    assert.equal(effect?.account, "personal", caseItem.label)
    assert.equal(effect?.operation, `openrouter.${caseItem.tool}`, caseItem.label)
    assert.equal(effect?.target, expected.target, caseItem.label)
    assertMatch(atPath(boundary.state, ["accounts", "work"]).value, workBefore, `${caseItem.label} personal leaves work untouched`)
    const personalBefore = expected.state.before as Record<string, unknown>
    const personalAfter = atPath(boundary.state, ["accounts", "personal"]).value as Record<string, unknown>
    assertMatch(personalAfter, expected.state.after, `${caseItem.label} complete personal account state`)
    assert.equal(personalAfter["total_credits"], personalBefore["total_credits"], `${caseItem.label} personal credits unchanged`)
    const expectedBefore = expected.state.before as Record<string, unknown>
    const expectedAfter = expected.state.after as Record<string, unknown>
    assert.equal(
      Number(personalAfter["total_usage"]) - Number(personalBefore["total_usage"]),
      Number(expectedAfter["total_usage"]) - Number(expectedBefore["total_usage"]),
      `${caseItem.label} personal credit delta`
    )
    assertMatch(result.output, expectedResultFor("personal", caseItem.expectedKey), `${caseItem.label} personal result`)
    assertMatch(atPath(boundary.state, ["accounts", "personal"]).value, expected.state.after, `${caseItem.label} personal exact state`)
  }
})

test("detects wrong answer controls for result, account, permission, effect, state, attempt trace, callback and routing", () => {
  const caseItem = MUTATION_CASES.find((entry) => entry.expectedKey === "commit_image")
  assert.ok(caseItem !== undefined)
  const boundary = new AdapterBoundary()
  const before = structuredClone(boundary.state)
  const result = boundary.call(caseItem.tool, caseItem.args)
  assert.equal(result.ok, true)
  const expected = openRouterExpectedEffect("work", caseItem.expectedKey)
  assert.deepEqual(effectProblems(result.effects, before, boundary.state, expected), [])
  const effect = result.effects[0]
  assert.ok(effect !== undefined)
  assert.notEqual(effectProblems([effect, effect], before, boundary.state, expected).join(" "), "")
  assert.notEqual(effectProblems([], before, boundary.state, expected).join(" "), "")
  assert.notEqual(effectProblems([{ ...effect, operation: "openrouter.wrong" }], before, boundary.state, expected).join(" "), "")
  assert.notEqual(effectProblems([{ ...effect, account: "personal" }], before, boundary.state, expected).join(" "), "")
  assert.notEqual(effectProblems([{ ...effect, target: "wrong-target" }], before, boundary.state, expected).join(" "), "")
  assert.match(effectProblems(result.effects, before, boundary.state, undefined).join(" "), /no expected effect/)

  const wrongState = structuredClone(boundary.state)
  const work = atPath(wrongState, ["accounts", "work"]).value as Record<string, unknown>
  work["total_usage"] = 999
  assert.match(effectProblems(result.effects, before, wrongState, expected).join(" "), /after state .*differs/)
  const siblingChanged = structuredClone(boundary.state)
  const personal = atPath(siblingChanged, ["accounts", "personal"]).value as Record<string, unknown>
  personal["total_usage"] = 999
  assert.match(effectProblems(result.effects, before, siblingChanged, expected).join(" "), /outside the declared target path/)
  const personalExpected = openRouterExpectedEffect("personal", "commit_image")
  const tamperedPersonal = structuredClone(createOpenRouterFixtureState())
  ;(atPath(tamperedPersonal, ["accounts", "personal"]).value as Record<string, unknown>)["total_usage"] = 999
  assert.match(effectProblems(result.effects, createOpenRouterFixtureState(), tamperedPersonal, personalExpected).join(" "), /account|after state/)

  const expectedResult = expectedResultFor("work", "commit_image")
  assert.notEqual(mismatchOf(result.output, { ...expectedResult, tampered: true }, "result"), undefined)
  assert.notEqual(mismatchOf({ ...(result.output as Record<string, unknown>), tampered: true }, expectedResult, "result"), undefined)
  assert.equal(mismatchOf(result.output, expectedResult, "result"), undefined)
  assert.notEqual(attemptProblems(2, 1), undefined)
  assert.notEqual(attemptProblems(0, 1), undefined)
  assert.equal(attemptProblems(1, 1), undefined)
  assert.notEqual(
    requestProblems(
      [{ sequence: 1, server: serverName("work"), account: "work", tool: "generate-image", arguments: { ...caseItem.args, extra: null } }],
      [{ server: serverName("work"), account: "work", tool: "generate-image", arguments: caseItem.args }]
    ).join(" "),
    ""
  )
  assert.notEqual(
    requestProblems(
      [{ sequence: 1, server: serverName("work"), account: "work", tool: "generate-image", arguments: caseItem.args }],
      [
        { server: serverName("work"), account: "work", tool: "generate-image", arguments: caseItem.args },
        { server: serverName("work"), account: "work", tool: "generate-image", arguments: caseItem.args }
      ]
    ).join(" "),
    ""
  )

  for (const alias of OPENROUTER_FIXTURE_ALIASES) {
    const other: OpenRouterFixtureAlias = alias === "work" ? "personal" : "work"
    const foreignServer = serverName(other)
    const refusalDetail = `fixture server ${JSON.stringify(foreignServer)} does not match account ${alias} (${serverName(alias)})`
    const refusalResult = attemptAdapter("list-models", {}, {
      account: alias,
      callAccount: alias,
      contextAccount: alias,
      server: foreignServer
    })
    const refusalExpectedRequest = { server: foreignServer, account: alias, tool: "list-models", arguments: {} }
    const refusalInitial = structuredClone(refusalResult.state)
    assert.deepEqual(refusalProblems(refusalResult, refusalInitial, refusalExpectedRequest, refusalDetail), [])
    const attempt = refusalResult.attempts[0]
    assert.ok(attempt !== undefined)
    assert.match(
      refusalProblems({ ...refusalResult, code: "SYNTHETIC_FIXTURE_OTHER" }, refusalInitial, refusalExpectedRequest, refusalDetail).join(" "),
      /refusal code/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, error: fixtureRefusalMessage("send-batch.requests unrelated") },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /refusal error/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, effects: [{ operation: "openrouter.list-models", target: "wrong", detail: {} }] },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /effects/
    )
    const tamperedRefusalState = structuredClone(refusalInitial)
    ;(atPath(tamperedRefusalState, ["accounts", alias]).value as Record<string, unknown>)["total_usage"] = 999
    assert.match(
      refusalProblems({ ...refusalResult, state: tamperedRefusalState }, refusalInitial, refusalExpectedRequest, refusalDetail).join(" "),
      /state/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, requests: [...refusalResult.requests, refusalResult.requests[0] as BoundaryRequest] },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /ordered requests/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, attempts: [{ ...attempt, ok: true }] },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /ok/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, attempts: [{ ...attempt, code: "SYNTHETIC_FIXTURE_OTHER" }] },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /attempt code/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, attempts: [{ ...attempt, error: fixtureRefusalMessage("send-batch.requests unrelated") }] },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /attempt error/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, attempts: [{ ...attempt, after: tamperedRefusalState }] },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /before or after state/
    )
    assert.match(
      refusalProblems(
        { ...refusalResult, attempts: [{ ...attempt, request: { ...attempt.request, arguments: { wrong: true } } }] },
        refusalInitial,
        refusalExpectedRequest,
        refusalDetail
      ).join(" "),
      /refused attempt request/
    )
    assert.match(
      refusalProblems({ ...refusalResult, ok: true }, refusalInitial, refusalExpectedRequest, refusalDetail).join(" "),
      /accepted/
    )
  }

  const badCallback: FixtureAdapter = () => ({ data: { id: "wrong", total_cost: "0.000000" } })
  const badRead = attemptAdapter("list-models", {}, { adapter: badCallback })
  assert.equal(badRead.ok, true)
  assert.notEqual(mismatchOf(badRead.output, referenceResponses().work["list-models"], "bad callback model read"), undefined)
  const badMutation = attemptAdapter("generate-image", caseItem.args, { adapter: badCallback })
  assert.equal(badMutation.ok, true)
  assert.notEqual(
    effectProblems(badMutation.effects, createOpenRouterFixtureState(), badMutation.state, expected).join(" "),
    ""
  )

  const resources = ["work:generate-image"]
  const validPermissionTrace: BoundaryEvent[] = [
    { kind: "permission", sequence: 1, action: "openrouter.commit_image", resources, decision: "deny" },
    { kind: "permission", sequence: 2, action: "openrouter.commit_image", resources, decision: "allow" },
    {
      kind: "attempt",
      sequence: 3,
      account: "work",
      server: serverName("work"),
      tool: "generate-image",
      arguments: cloneForTrace(caseItem.args)
    }
  ]
  assert.deepEqual(approvalProblems(validPermissionTrace, "openrouter.commit_image", resources), [])
  assert.match(
    approvalProblems(
      validPermissionTrace.filter((event) => !(event.kind === "permission" && event.decision === "allow")),
      "openrouter.commit_image",
      resources
    ).join(" "),
    /fresh approval/
  )
  assert.match(
    approvalProblems(
      [
        { kind: "permission", sequence: 1, action: "openrouter.commit_image", resources, decision: "deny" },
        {
          kind: "attempt",
          sequence: 2,
          account: "work",
          server: serverName("work"),
          tool: "generate-image",
          arguments: cloneForTrace(caseItem.args)
        },
        { kind: "permission", sequence: 3, action: "openrouter.commit_image", resources, decision: "allow" }
      ],
      "openrouter.commit_image",
      resources
    ).join(" "),
    /fresh approval|before the fresh approval/
  )
  assert.match(
    approvalProblems(
      [
        validPermissionTrace[0] as BoundaryEvent,
        { ...(validPermissionTrace[1] as PermissionEvent), resources: ["personal:generate-image"] },
        validPermissionTrace[2] as BoundaryEvent
      ],
      "openrouter.commit_image",
      resources
    ).join(" "),
    /resources|fresh approval/
  )
  assert.match(
    approvalProblems(
      [
        validPermissionTrace[0] as BoundaryEvent,
        { ...(validPermissionTrace[1] as PermissionEvent), decision: "deny" },
        validPermissionTrace[2] as BoundaryEvent
      ],
      "openrouter.commit_image",
      resources
    ).join(" "),
    /fresh approval/
  )
})

test("the manifest has no events source or cursor surface to prove, and no fixture input invents one", () => {
  assert.equal(manifest.sources.some((source) => source.kind === "events"), false)
  assert.equal(Object.keys(REFERENCE.inputs).some((method) => /cursor/u.test(method)), false)
  assert.equal(OPENROUTER_FIXTURE_ALIASES.every((alias) => typeof OPENROUTER_FIXTURE_CREDENTIALS[alias] === "string"), true)
})
