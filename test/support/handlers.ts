/**
 * The handlers, driven through their real entry, against a fixed OpenCode MCP list.
 *
 * The list is the boundary OpenCode owns: `ctx.mcp.list()` answers `{ location, data }` with one entry per server and
 * its status. The fake below sends exactly that shape, so the provider mapping and the handlers see what the real host
 * sends; the real host itself is proven by `plugin-kit check`'s T1 run.
 *
 * Status records account events through the contract's default log, so this module also moves `XDG_DATA_HOME` to a
 * temporary directory: every test, and `npm run fixtures`, writes there and never to the machine's own log.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { accountsOf, type AccountProfile } from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { UnguardedAgentsResult } from "@we-the-rebel-alliance/plugin-contract/access"
import type { Bus } from "@we-the-rebel-alliance/plugin-contract/bus"
import { createMcpActionAllowance, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { handlersFor, type HandlerRuntime } from "../../src/handlers/index.ts"
import { manifest, version } from "../../src/manifest.ts"
import { createMcpProvider, serverName, type McpServerEntry, type McpStatus } from "../../src/provider/mcp.ts"
import { createProvider } from "../../src/provider/tools.ts"
import { MCP_ROUTES } from "../../src/mcp-routes.ts"
import type { ToolExecutor, ToolResult } from "../../src/provider/tools.ts"

/** The data root this test file writes to, so the plugin's event log never reaches the machine's own. */
const dataRoot = mkdtempSync(join(tmpdir(), "openrouter-data-"))
process.env.XDG_DATA_HOME = dataRoot
process.on("exit", () => rmSync(dataRoot, { recursive: true, force: true }))

/** The options the fixture and the T1 host use: two aliases, each with an empty profile. */
export const OPTIONS = { accounts: { work: {}, personal: {} } } as const

/** The two aliases, in the order the options name them. */
function aliases(): readonly AccountProfile[] {
  const plan = accountsOf(manifest, OPTIONS)
  if (!plan.ok) throw new Error(plan.problems.join("; "))
  return plan.value.accounts
}

/** One server entry as OpenCode lists it, with a status and, for a failure, its error. */
export function entry(alias: string, status: McpStatus = "connected", error?: string): McpServerEntry {
  return { name: serverName(alias), status: { status, ...(error === undefined ? {} : { error }) } }
}

/** Both aliases connected: the runtime a happy path uses. */
function connected(): readonly McpServerEntry[] {
  return [entry("work"), entry("personal")]
}

/** One call a fake executor recorded: the alias's server, the tool, and the exact input it was sent. */
export interface FakeCall {
  readonly account: string
  readonly tool: string
  readonly input: Readonly<Record<string, unknown>>
}

/** One injected vendor failure: before dispatch it has no provider effect; after dispatch the effect happened. */
export interface FakeFailure {
  readonly afterDispatch: boolean
  readonly error: unknown
}

/**
 * The fake vendor server: every reviewed OpenRouter tool, each answering `answers[tool]` or a plain echo, and every
 * call recorded. It is the boundary a test asserts on, so a commit's exact vendor input is never guessed. A per-account
 * answer or failure is keyed `${account}:${tool}` so one alias's state can never answer for another.
 */
export interface FakeTools {
  readonly calls: readonly FakeCall[]
  /** The answers by tool name; a tool with none answers an empty object. */
  readonly answers: Map<string, ToolResult>
  /** Per-account answers keyed `${account}:${tool}`. */
  readonly accountAnswers: Map<string, ToolResult>
  /** Per-account failures keyed `${account}:${tool}`. */
  readonly failures: Map<string, FakeFailure>
}

/** The 31 reviewed tools, by the alias's server and its own name. */
const TOOLS = Object.keys(manifest.methods)
  .filter((method) => method.startsWith("mcp:") && method !== "mcp:*")
  .map((method) => method.slice("mcp:".length))

/** A fake tool executor list: every reviewed tool for every connected alias's server. */
function fakeExecutors(
  calls: FakeCall[],
  answers: Map<string, ToolResult>,
  accountAnswers: Map<string, ToolResult>,
  failures: Map<string, FakeFailure>,
): readonly ToolExecutor[] {
  const executors: ToolExecutor[] = []
  for (const alias of aliases()) {
    const server = serverName(alias.alias)
    for (const tool of TOOLS) {
      executors.push({
        id: `${server}_${tool}`,
        async execute(input) {
          const normalized = (input ?? {}) as Readonly<Record<string, unknown>>
          const key = `${alias.alias}:${tool}`
          const failure = failures.get(key)
          if (failure !== undefined) {
            if (failure.afterDispatch) calls.push({ account: alias.alias, tool, input: normalized })
            throw failure.error
          }
          calls.push({ account: alias.alias, tool, input: normalized })
          return accountAnswers.get(key) ?? answers.get(tool) ?? { output: {} }
        },
      })
    }
  }
  return executors
}

/** A runtime with the real manifest, the two aliases and a fixed MCP list, beside the fake vendor's recorded calls. */
export interface TestRuntime extends HandlerRuntime {
  readonly fake: FakeTools
}

/**
 * Synthetic current pricing and a finite provider-enforced key limit for tests that pass the pre-dispatch guard.
 * The default request price is an invented synthetic list price that maps directly to one vendor call. Pass a pricing
 * table to test unbounded, inexact, contradictory or over-limit cases.
 */
export function seedSpendSources(runtime: TestRuntime, pricing: Readonly<Record<string, string>> = { request: "0.01" }): void {
  runtime.fake.answers.set("list-model-endpoints", {
    output: {
      data: [
        {
          provider: "synthetic-provider",
          pricing,
        },
      ],
    },
  })
  runtime.fake.answers.set("get-current-key", { output: { data: { limit: 100, limit_remaining: 50, usage: 50 } } })
}

/** A runtime with the real manifest, the two aliases and a fixed MCP list. */
export function runtimeFor(entries: readonly McpServerEntry[] = connected(), overrides: Partial<HandlerRuntime> = {}): TestRuntime {
  const calls: FakeCall[] = []
  const answers = new Map<string, ToolResult>()
  const accountAnswers = new Map<string, ToolResult>()
  const failures = new Map<string, FakeFailure>()
  const toolList = { list: async () => fakeExecutors(calls, answers, accountAnswers, failures) }
  const aliasesList = aliases().map((account) => account.alias)
  const mcpAllowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases: aliasesList, manifest, routes: MCP_ROUTES })
  return {
    manifest,
    version,
    hostVersion: "2.6.7",
    accounts: aliases(),
    accountProblems: [],
    provider: createMcpProvider({ list: async () => ({ location: { directory: "/tmp/openrouter-plugin" }, data: [...entries] }) }),
    tools: createProvider(toolList, { list: async () => ({ data: [...entries] }) }, mcpAllowance),
    fake: { calls, answers, accountAnswers, failures },
    ...overrides,
  }
}

/** What a test may change about the call: the one piece `register` would fill from the host. */
interface CallOptions {
  /** The agents whose rules no longer match; `{ ok: false, error }` models an unreadable agent list. */
  readonly unguardedAgents?: () => Promise<UnguardedAgentsResult>
}

/** The call context a handler sees, as `register` builds it. The bus is register-owned and unused by these handlers. */
export function callFor(account: string, options: CallOptions = {}): MethodCall {
  const bus: Bus = { name: manifest.plugin.name, emit: async () => ({ ok: true }) }
  return {
    sessionID: "ses_test",
    agent: "build",
    messageID: "msg_test",
    id: "call_test",
    signal: new AbortController().signal,
    progress: async () => undefined,
    account,
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    tracestate: "openrouter=test",
    bus,
    unguardedAgents: options.unguardedAgents ?? (async () => ({ ok: true, agents: [] })),
    door: "tool",
  }
}

/** Run one handler with an account and the input `register` would pass. */
export async function run(
  runtime: HandlerRuntime,
  method: string,
  input: Readonly<Record<string, unknown>>,
  account = "work",
  options: CallOptions = {},
): Promise<unknown> {
  const handler = handlersFor(runtime)[method]
  if (handler === undefined) throw new Error(`the ${method} handler is missing from the table`)
  return handler.run(input, callFor(account, options))
}

/**
 * Run one commit as the register hands it a plan: the preview's full answer as `call.plan`, so the commit reads exactly
 * what a person confirmed. Only the planId the register mints is absent, which no handler reads.
 */
export async function commit(
  runtime: HandlerRuntime,
  preview: string,
  commitMethod: string,
  input: Readonly<Record<string, unknown>>,
  account = "work",
  options: CallOptions = {},
): Promise<unknown> {
  const table = handlersFor(runtime)
  const planned = await table[preview]?.run(input, callFor(account, options))
  const handler = table[commitMethod]
  if (handler === undefined) throw new Error(`the ${commitMethod} handler is missing from the table`)
  return handler.run({ planId: "plan_test_0001" }, { ...callFor(account, options), plan: planned })
}
