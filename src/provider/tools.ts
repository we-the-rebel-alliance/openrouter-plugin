/**
 * The tool runner: OpenRouter's own hosted MCP tools through OpenCode's public executors, and the typed paid boundary.
 *
 * OpenCode registers one remote MCP server per account alias, named `openrouter` for `default` and `openrouter-<alias>`
 * otherwise, and gives each vendor tool the id `<server>_<tool>`. Tools run through that executor with the caller's own
 * context, so the session's rules still apply and the plugin holds no credential.
 *
 * Each action-backed raw write asks every time through the shared MCP guard on a direct call.
 * A declared action's commit runs its vendor tool under a fresh inner call id dispatched to the guard, so the commit
 * asks once in total and every direct raw write keeps asking.
 */
import { randomUUID } from "node:crypto"
import type { ToolContext } from "@opencode/plugin/promise/tool"
import { toolAction } from "@we-the-rebel-alliance/plugin-contract/access"
import { DECLINED_NEXT_STEP, type McpActionAllowance, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { ToolError, signInNext } from "./errors.ts"
import { serverName, type McpStatus } from "./mcp.ts"

/** What the host's MCP tool executor returns, as much of it as this plugin reads. */
export interface ToolResult {
  readonly content?: string | readonly { readonly type?: string; readonly text?: string; readonly [key: string]: unknown }[]
  readonly output?: unknown
}

/** One tool OpenCode lists: the vendor's own, keyed by its effective id. */
export interface ToolExecutor {
  readonly id: string
  execute(input: unknown, context: unknown): Promise<ToolResult>
}

/** The host's tool list, as `ctx.tool.list()` reports it. */
interface ToolList {
  list(): Promise<readonly ToolExecutor[]>
}

/** One server's connection state, as `ctx.mcp.list()` reports it. */
interface ServerState {
  readonly name: string
  readonly status: { readonly status: McpStatus; readonly error?: string | undefined }
}

/** The host's MCP server list, as `ctx.mcp.list()` reports it. */
interface ServerList {
  list(): Promise<{ readonly data: readonly ServerState[] }>
}

/** The seven vendor tools whose direct MCP route is guarded against raw calls. */
const PAID_TOOLS = new Set([
  "send-message",
  "send-batch",
  "send-decision",
  "transcribe-audio",
  "generate-image",
  "generate-speech",
  "generate-video",
])

/** What the runner needs from the host: the executors and the server states. */
export interface Provider {
  /** Run one OpenRouter tool for one alias as the calling session's agent. */
  run(call: Pick<MethodCall, "account" | "sessionID" | "agent" | "messageID" | "id" | "signal" | "progress" | "door">, tool: string, input: Readonly<Record<string, unknown>>): Promise<ToolResult>
  /** Run one typed paid commit through the vendor tool under a fresh inner call id. */
  runPaid(call: Pick<MethodCall, "account" | "sessionID" | "agent" | "messageID" | "id" | "signal" | "progress" | "door">, tool: string, input: Readonly<Record<string, unknown>>): Promise<ToolResult>
  /** Whether the alias's server currently offers one tool. */
  offers(account: string, tool: string): Promise<boolean>
}

/** The tool id OpenCode gives an MCP tool: the server name, an underscore, and the tool's own name. */
function toolID(server: string, tool: string): string {
  return `${server.replaceAll(".", "_")}_${tool}`
}

/** The host's tool context for one call, with the fresh inner call id a commit dispatched. */
function toolContext(call: Pick<MethodCall, "sessionID" | "agent" | "messageID" | "id" | "signal" | "progress" | "door">, id: string): ToolContext {
  return {
    sessionID: call.sessionID,
    agent: call.agent,
    messageID: call.messageID,
    id,
    signal: call.signal,
    progress: (update: Record<string, unknown>) => call.progress(update),
    codemode: call.door === "codemode",
  } as unknown as ToolContext
}

/** The refusal a missing executor earns, read from the alias's own server state. It happens before dispatch. */
async function unreachable(tool: string, server: string, state: ServerState | undefined): Promise<ToolError> {
  if (state?.status.status === "needs_auth") {
    return new ToolError("NEEDS_SIGN_IN", `${server} needs an OpenRouter sign-in, so ${tool} was not dispatched`, signInNext(server), "none")
  }
  if (state?.status.status === "disabled") {
    return new ToolError("UNAVAILABLE", `the ${server} MCP server is disabled, so ${tool} was not dispatched`, `Enable ${server} in the person's MCP settings.`, "none")
  }
  if (state?.status.status === "failed") {
    return new ToolError(
      "UNAVAILABLE",
      `the ${server} MCP server failed, so ${tool} was not dispatched: ${state.status.error ?? "the host gave no reason"}`,
      "Check the connection, then read the status.",
      "none",
    )
  }
  return new ToolError("UNAVAILABLE", `OpenCode lists no OpenRouter tool ${server}_${tool}, so nothing was dispatched`, `Wait for ${server} to finish connecting, then try again.`, "none")
}

const PERMISSION_TAGS = new Set(["Permission.BlockedError", "Permission.DeclinedError", "Permission.CorrectedError"])

/** True when an error, or any nested `error`/`cause` inside an OpenCode `Tool.Error`, is a host permission refusal. */
function isPermissionRefusal(error: unknown, seen = new Set<unknown>()): boolean {
  if (typeof error !== "object" || error === null || seen.has(error)) return false
  seen.add(error)
  const record = error as {
    readonly _tag?: unknown
    readonly tag?: unknown
    readonly name?: unknown
    readonly code?: unknown
    readonly error?: unknown
    readonly cause?: unknown
  }
  for (const field of [record._tag, record.tag, record.code, record.name]) {
    if (typeof field === "string" && PERMISSION_TAGS.has(field)) return true
  }
  return isPermissionRefusal(record.error, seen) || isPermissionRefusal(record.cause, seen)
}

/** One error's message, unwrapped from an OpenCode `Tool.Error` that carries the real failure in its `error` field. */
function messageOf(error: unknown): string {
  const inner = typeof error === "object" && error !== null ? (error as { readonly error?: unknown }).error : undefined
  const source = inner instanceof Error ? inner : error
  return source instanceof Error ? source.message : String(source)
}

/**
 * The refusal an executor's own error becomes. A permission refusal the host already made keeps `PERMISSION_DENIED`:
 * the person declined, or the host blocked the call, and that is not a provider outage.
 */
function failureOf(tool: string, account: string, server: string, error: unknown): ToolError {
  if (isPermissionRefusal(error)) {
    return new ToolError(
      "PERMISSION_DENIED",
      `${server} refused ${tool} for ${account} before dispatch: the person declined it or the host blocked it`,
      DECLINED_NEXT_STEP,
      "none",
    )
  }
  return new ToolError(
    "UNAVAILABLE",
    `OpenRouter's ${tool} failed for ${account} after dispatch may have started: ${messageOf(error)}`,
    "Read the account's status; for a paid call do not repeat it automatically and check get-generation, get-batch or get-video before deciding with the person. A free read spends nothing.",
    "uncertain",
  )
}

/** A failure before any executor was entered: proven no provider dispatch. */
function beforeDispatch(tool: string, account: string, error: unknown): ToolError {
  return new ToolError(
    "UNAVAILABLE",
    `OpenRouter's ${tool} could not be dispatched for ${account}: ${messageOf(error)}`,
    "Read the account's status, then plan again when the connection is ready.",
    "none",
  )
}

/** The provider over OpenCode's own tool executors and server list. */
export function createProvider(tools: ToolList, servers: ServerList, mcpAllowance?: McpActionAllowance): Provider {
  async function stateOf(account: string): Promise<ServerState | undefined> {
    const name = serverName(account)
    const listed = await servers.list().catch(() => ({ data: [] as readonly ServerState[] }))
    return listed.data.find((entry) => entry.name === name)
  }

  async function executeTool(
    call: Pick<MethodCall, "account" | "sessionID" | "agent" | "messageID" | "id" | "signal" | "progress" | "door">,
    tool: string,
    run: () => Promise<ToolResult>,
  ): Promise<ToolResult> {
    const server = serverName(call.account)
    try {
      call.signal.throwIfAborted()
      try {
        return await run()
      } catch (error) {
        if (call.signal.aborted) {
          throw new ToolError(
            "UNAVAILABLE",
            `${server}'s ${tool} for ${call.account} was cancelled after dispatch may have started: ${messageOf(error)}`,
            "Do not repeat it automatically. Check the account's status and get-generation, get-batch or get-video before deciding on a new plan.",
            "uncertain",
          )
        }
        const state = await stateOf(call.account)
        if (state?.status.status === "needs_auth") {
          throw new ToolError(
            "NEEDS_SIGN_IN",
            `${server} refused the call for ${call.account} after dispatch may have started and needs a sign-in`,
            signInNext(server),
            "uncertain",
          )
        }
        throw failureOf(tool, call.account, server, error)
      }
    } catch (error) {
      if (error instanceof ToolError) throw error
      throw beforeDispatch(tool, call.account, error)
    }
  }

  async function runTool(
    call: Pick<MethodCall, "account" | "sessionID" | "agent" | "messageID" | "id" | "signal" | "progress" | "door">,
    tool: string,
    input: Readonly<Record<string, unknown>>,
  ): Promise<ToolResult> {
    const server = serverName(call.account)
    try {
      call.signal.throwIfAborted()
      const executor = (await tools.list()).find((entry) => entry.id === toolID(server, tool))
      // A cancellation can land while the list is in flight, before any executor exists to abort.
      call.signal.throwIfAborted()
      if (executor === undefined) throw await unreachable(tool, server, await stateOf(call.account))
      return await executeTool(call, tool, async () => {
        const innerId = `call_${randomUUID()}`
        const release = mcpAllowance?.dispatch(innerId, toolAction(server, tool))
        try {
          return await executor.execute(input, toolContext(call, innerId))
        } finally {
          release?.()
        }
      })
    } catch (error) {
      if (error instanceof ToolError) throw error
      throw beforeDispatch(tool, call.account, error)
    }
  }

  return {
    async run(call, tool, input) {
      return runTool(call, tool, input)
    },

    async runPaid(call, tool, input) {
      if (!PAID_TOOLS.has(tool)) throw beforeDispatch(tool, call.account, new Error("not a paid vendor tool"))
      return runTool(call, tool, input)
    },

    async offers(account, tool) {
      const server = serverName(account)
      return (await tools.list()).some((entry) => entry.id === toolID(server, tool))
    },
  }
}
