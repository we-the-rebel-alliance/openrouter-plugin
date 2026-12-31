/**
 * A counted, deterministic provider double for the release replay probes.
 *
 * It sits at the same OpenCode MCP tool boundary as `test/support/handlers.ts` and uses the synthetic outputs in
 * `fixtures/beta/fake-provider.json`: no network, provider call, credential or real account is involved. Every call is
 * counted, every paid tool records one logical submission, one simulated charge in whole microdollars and one generated
 * object with a deterministic id. The state can be written to a JSON file so a second process after a restart sees
 * exactly the submissions, charges and objects the first process accepted.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { createMcpActionAllowance } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest, version } from "../../src/manifest.ts"
import { MCP_ROUTES } from "../../src/mcp-routes.ts"
import { createMcpProvider, serverName, type McpServerEntry } from "../../src/provider/mcp.ts"
import { createProvider, type ToolExecutor, type ToolResult } from "../../src/provider/tools.ts"
import type { HandlerRuntime } from "../../src/handlers/index.ts"

/** One synthetic paid operation this double can run. */
export interface CountedMethod {
  readonly plan: string
  readonly commit: string
  readonly tool: string
  readonly lookup: string
  readonly idKey: "id" | "job_id" | "batch_id"
  readonly lookupInput: (data: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>
}

const objectId = (data: Readonly<Record<string, unknown>>, key: string): string => String(data[key])

/** The seven paid actions, in manifest order, with their fixture output and lookup shape. */
export const COUNTED_METHODS: readonly CountedMethod[] = [
  {
    plan: "plan_image",
    commit: "commit_image",
    tool: "generate-image",
    lookup: "get-generation",
    idKey: "id",
    lookupInput: (data) => ({ id: objectId(data, "id") }),
  },
  {
    plan: "plan_speech",
    commit: "commit_speech",
    tool: "generate-speech",
    lookup: "get-generation",
    idKey: "id",
    lookupInput: (data) => ({ id: objectId(data, "id") }),
  },
  {
    plan: "plan_video",
    commit: "commit_video",
    tool: "generate-video",
    lookup: "get-video",
    idKey: "job_id",
    lookupInput: (data) => ({ id: objectId(data, "job_id") }),
  },
  {
    plan: "plan_transcription",
    commit: "commit_transcription",
    tool: "transcribe-audio",
    lookup: "get-generation",
    idKey: "id",
    lookupInput: (data) => ({ id: objectId(data, "id") }),
  },
  {
    plan: "plan_message",
    commit: "commit_message",
    tool: "send-message",
    lookup: "get-generation",
    idKey: "id",
    lookupInput: (data) => ({ id: objectId(data, "id") }),
  },
  {
    plan: "plan_batch",
    commit: "commit_batch",
    tool: "send-batch",
    lookup: "get-batch",
    idKey: "batch_id",
    lookupInput: (data) => ({ batch_id: objectId(data, "batch_id") }),
  },
  {
    plan: "plan_decision",
    commit: "commit_decision",
    tool: "send-decision",
    lookup: "get-generation",
    idKey: "id",
    lookupInput: (data) => ({ id: objectId(data, "id") }),
  },
]

/** One paid tool's fixture answer. The fixture stores the ToolResult output object, often with `data`. */
interface PaidFixture {
  readonly data?: Readonly<Record<string, unknown>>
  readonly text?: string
}

interface ProviderFixture {
  readonly version: number
  readonly provenance: string
  readonly paid: Readonly<Record<string, Readonly<Record<string, PaidFixture>>>>
}

/** The state a count probe reads back, and which persists across a process restart. */
export interface CountedState {
  readonly version: 1
  readonly fixtureVersion: number
  /** Calls to every tool, including free lookups, keyed `account:tool`. */
  readonly requests: Record<string, number>
  /** Logical paid submissions, keyed `account:tool`. */
  readonly submissions: Record<string, number>
  /** Simulated charges in whole microdollars, keyed `account:tool`. */
  readonly chargesMicros: Record<string, number>
  /** Accepted objects, keyed `account:tool`, with the exact answer data the provider created. */
  readonly objects: Record<string, Readonly<Record<string, unknown>>[]>
}

/** One recorded call, kept in memory for assertions. */
export interface CountedCall {
  readonly account: string
  readonly tool: string
  readonly input: Readonly<Record<string, unknown>>
}

/** How one accepted paid request loses its reply. */
export type DropReply = "throw" | { readonly exitCode: number }

/** The fixture loaded once, with the synthetic data current at module load. */
const fixture = JSON.parse(readFileSync(new URL("../../fixtures/beta/fake-provider.json", import.meta.url), "utf8")) as ProviderFixture

/** The exact whole microdollars of one fixture total_cost, as the plugin converts it. */
export function microsOfCost(value: unknown): number {
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/u.exec(String(value).trim())
  if (match === null) throw new Error(`the synthetic fixture cost is not an exact USD amount: ${String(value)}`)
  const whole = BigInt(match[1] ?? "0")
  const fraction = `${match[2] ?? ""}000000`.slice(0, 6)
  return Number(whole * 1_000_000n + BigInt(fraction))
}

/** A deterministic id for one logical submission: the fixture's `-1` suffix becomes the submission number. */
function withSubmissionNumber(data: Readonly<Record<string, unknown>>, number: number): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...data }
  for (const key of ["id", "generation_id", "job_id", "batch_id"]) {
    const value = copy[key]
    if (typeof value === "string" && value.endsWith("-1")) copy[key] = `${value.slice(0, -2)}-${number}`
  }
  return copy
}

/** The empty state for one fixture version. */
function emptyState(): CountedState {
  return { version: 1, fixtureVersion: fixture.version, requests: {}, submissions: {}, chargesMicros: {}, objects: {} }
}

/** A counted deterministic stand-in at the OpenCode MCP tool boundary. */
export class CountedStandIn {
  private data: CountedState
  private readonly statePath: string | undefined
  private dropReply: ((account: string, tool: string) => DropReply | undefined) | undefined
  readonly calls: CountedCall[] = []
  readonly fixtureVersion = fixture.version
  readonly provenance = fixture.provenance

  constructor(options: { readonly statePath?: string } = {}) {
    this.statePath = options.statePath
    if (options.statePath !== undefined && existsSync(options.statePath)) {
      this.data = JSON.parse(readFileSync(options.statePath, "utf8")) as CountedState
    } else {
      this.data = emptyState()
      this.persist()
    }
  }

  private persist(): void {
    if (this.statePath !== undefined) writeFileSync(this.statePath, `${JSON.stringify(this.data, null, 2)}\n`)
  }

  /** Drop the next accepted reply for a tool, or stop dropping replies. */
  dropReplies(predicate: ((account: string, tool: string) => DropReply | undefined) | undefined): void {
    this.dropReply = predicate
  }

  /** The current durable state. */
  state(): CountedState {
    return structuredClone(this.data)
  }

  /** One account and tool's observed counts. */
  counts(account: string, tool: string): { readonly requests: number; readonly submissions: number; readonly chargesMicros: number; readonly objects: number } {
    const key = `${account}:${tool}`
    return {
      requests: this.data.requests[key] ?? 0,
      submissions: this.data.submissions[key] ?? 0,
      chargesMicros: this.data.chargesMicros[key] ?? 0,
      objects: this.data.objects[key]?.length ?? 0,
    }
  }

  /** Every tool's total requests, for the zero-side proof. */
  totalRequests(): number {
    return Object.values(this.data.requests).reduce((sum, count) => sum + count, 0)
  }

  /** Every paid tool's total submissions, for the zero-side proof. */
  totalSubmissions(): number {
    return Object.values(this.data.submissions).reduce((sum, count) => sum + count, 0)
  }

  /** Every simulated charge in whole microdollars, for the cost accounting proof. */
  totalChargesMicros(): number {
    return Object.values(this.data.chargesMicros).reduce((sum, count) => sum + count, 0)
  }

  /** Every generated object's count, for the zero-side proof. */
  totalObjects(): number {
    return Object.values(this.data.objects).reduce((sum, items) => sum + items.length, 0)
  }

  /** The objects one account and tool created, in order. */
  objects(account: string, tool: string): readonly Readonly<Record<string, unknown>>[] {
    return structuredClone(this.data.objects[`${account}:${tool}`] ?? [])
  }

  /** One deterministic read lookup over the objects this stand-in accepted. */
  lookup(account: string, _method: CountedMethod, input: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
    const wanted = new Set(Object.values(input).filter((value): value is string => typeof value === "string"))
    for (const [key, items] of Object.entries(this.data.objects)) {
      if (!key.startsWith(`${account}:`)) continue
      for (const item of items) {
        for (const field of ["id", "generation_id", "job_id", "batch_id"]) {
          if (typeof item[field] === "string" && wanted.has(item[field])) return structuredClone(item)
        }
      }
    }
    return undefined
  }

  /** Run one tool call, recording requests and, for a paid tool, the accepted submission, charge and object. */
  run(account: string, tool: string, input: Readonly<Record<string, unknown>>): ToolResult {
    const key = `${account}:${tool}`
    const normalized = structuredClone(input)
    this.calls.push({ account, tool, input: normalized })
    const next: CountedState = {
      ...this.data,
      requests: { ...this.data.requests, [key]: (this.data.requests[key] ?? 0) + 1 },
    }
    this.data = next
    const paid = COUNTED_METHODS.find((method) => method.tool === tool)
    if (paid !== undefined) {
      const answer = fixture.paid[account]?.[tool]
      if (answer === undefined) throw new Error(`the synthetic fixture has no ${tool} answer for ${account}`)
      const submission = (this.data.submissions[key] ?? 0) + 1
      const data = withSubmissionNumber(answer.data ?? {}, submission)
      const charge = answer.data?.total_cost === undefined ? 0 : microsOfCost(answer.data.total_cost)
      const objects = [...(this.data.objects[key] ?? []), data]
      this.data = {
        ...this.data,
        submissions: { ...this.data.submissions, [key]: submission },
        chargesMicros: { ...this.data.chargesMicros, [key]: (this.data.chargesMicros[key] ?? 0) + charge },
        objects: { ...this.data.objects, [key]: objects },
      }
      this.persist()
      const drop = this.dropReply?.(account, tool)
      if (drop === "throw") throw new Error(`the synthetic ${tool} accepted the request and lost the reply`)
      if (typeof drop === "object") process.exit(drop.exitCode)
      return { output: { ...(answer.text === undefined ? {} : { text: answer.text }), data } }
    }
    if (tool === "get-generation" || tool === "get-batch" || tool === "get-video") {
      const found = COUNTED_METHODS.map((method) => this.lookup(account, method, normalized)).find((item) => item !== undefined)
      this.persist()
      return { output: { data: found ?? {} } }
    }
    this.persist()
    return { output: { data: {} } }
  }
}

/** The two connected aliases and their options, matching the conformance fixture. */
export const COUNTED_OPTIONS = { accounts: { work: {}, personal: {} } } as const

function entries(): readonly McpServerEntry[] {
  return [
    { name: serverName("work"), status: { status: "connected" }, integrationID: "openrouter-work" },
    { name: serverName("personal"), status: { status: "connected" }, integrationID: "openrouter-personal" },
  ]
}

/** Every tool executor for every alias, backed by the counted stand-in. */
export function countedExecutors(standIn: CountedStandIn, aliases: readonly string[] = ["work", "personal"]): readonly ToolExecutor[] {
  const tools = Object.keys(manifest.methods)
    .filter((method) => method.startsWith("mcp:") && method !== "mcp:*")
    .map((method) => method.slice("mcp:".length))
  const executors: ToolExecutor[] = []
  for (const alias of aliases) {
    const server = serverName(alias)
    for (const tool of tools) {
      executors.push({
        id: `${server}_${tool}`,
        async execute(input) {
          return standIn.run(alias, tool, (input ?? {}) as Readonly<Record<string, unknown>>)
        },
      })
    }
  }
  return executors
}

/** A runtime with the real manifest, both aliases, the counted stand-in and no network. */
export function countedRuntime(
  standIn: CountedStandIn,
): HandlerRuntime & { readonly standIn: CountedStandIn } {
  const plan = accountsOf(manifest, COUNTED_OPTIONS)
  if (!plan.ok) throw new Error(plan.problems.join("; "))
  const serverEntries = entries()
  const aliases = plan.value.accounts.map((account) => account.alias)
  const executors = countedExecutors(standIn, aliases)
  const toolList = { list: async () => executors }
  const serverList = { list: async () => ({ data: [...serverEntries] }) }
  const allowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases, manifest, routes: MCP_ROUTES })
  return {
    manifest,
    version,
    hostVersion: "2.6.7",
    accounts: plan.value.accounts,
    accountProblems: [],
    provider: createMcpProvider(serverList),
    tools: createProvider(toolList, serverList, allowance),
    standIn,
  }
}

/** A temporary directory for a child process's journal and stand-in state, cleaned on exit. */
export function countedScratch(): { readonly directory: string; readonly cleanup: () => void } {
  const directory = mkdtempSync(join(tmpdir(), "openrouter-counted-"))
  return { directory, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}
