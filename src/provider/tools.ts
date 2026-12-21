/**
 * The tool runner: OpenRouter's own hosted MCP tools, run through OpenCode's executors.
 *
 * OpenCode registers one remote MCP server per account alias, named `openrouter` for `default` and `openrouter-<alias>`
 * otherwise, and gives each vendor tool the id `<server>_<tool>`. This module looks that executor up by those names and
 * runs it with the caller's own context, so the session's rules still apply and the plugin holds no credential. It never
 * calls the vendor itself and never reads a token: the host owns both.
 *
 * A preview never reaches this module. Only a commit runs a vendor tool, after the person confirmed the plan the preview
 * answered, so a paid or mutating call happens exactly once and only for the account the plan was made for.
 */
import type { ToolContext } from "@opencode/plugin/promise/tool"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { ToolError, signInNext } from "./errors.ts"
import { serverName, type McpStatus } from "./mcp.ts"

/** What the host's MCP tool executor returns, as much of it as this plugin reads. */
export interface ToolResult {
  readonly content?: string | readonly { readonly type?: string; readonly text?: string }[]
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

/** What the runner needs from the host: the tool executors and the server states. */
export interface Provider {
  /** Run one OpenRouter tool for one alias as the calling session's agent. */
  run(call: Pick<MethodCall, "account" | "sessionID" | "agent" | "messageID" | "id" | "signal" | "progress" | "door">, tool: string, input: Readonly<Record<string, unknown>>): Promise<ToolResult>
  /** Whether the alias's server currently offers one tool. */
  offers(account: string, tool: string): Promise<boolean>
}

/** The tool id OpenCode gives an MCP tool: the server name, an underscore, and the tool's own name. */
function toolID(server: string, tool: string): string {
  return `${server.replaceAll(".", "_")}_${tool}`
}

/** The host's tool context for one call, so the session's rules and cancellation reach the vendor's tool. */
function toolContext(call: Pick<MethodCall, "sessionID" | "agent" | "messageID" | "id" | "signal" | "progress" | "door">): ToolContext {
  return {
    sessionID: call.sessionID,
    agent: call.agent,
    messageID: call.messageID,
    id: call.id,
    signal: call.signal,
    progress: (update: Record<string, unknown>) => call.progress(update),
    codemode: call.door === "codemode",
  } as unknown as ToolContext
}

/** The refusal a missing executor earns, read from the alias's own server state. */
async function unreachable(tool: string, server: string, state: ServerState | undefined): Promise<ToolError> {
  if (state?.status.status === "needs_auth") return new ToolError("NEEDS_SIGN_IN", `${server} needs an OpenRouter sign-in, so ${tool} cannot run`, signInNext(server))
  if (state?.status.status === "disabled") return new ToolError("UNAVAILABLE", `the ${server} MCP server is disabled, so ${tool} cannot run`, `Enable ${server} in the person's MCP settings.`)
  if (state?.status.status === "failed") {
    return new ToolError("UNAVAILABLE", `the ${server} MCP server failed, so ${tool} cannot run: ${state.status.error ?? "the host gave no reason"}`, "Check the connection, then read the status.")
  }
  return new ToolError("UNAVAILABLE", `OpenCode lists no OpenRouter tool ${server}_${tool}`, `Wait for ${server} to finish connecting, then try again.`)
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
    return new ToolError("PERMISSION_DENIED", `${server} refused ${tool} for ${account}: the person declined it or the host blocked it`, "Ask the person to allow this call; the plugin does not retry a refused one.")
  }
  return new ToolError("UNAVAILABLE", `OpenRouter's ${tool} failed for ${account}: ${messageOf(error)}`, "Read the account's status, then try again; a paid call may have completed.")
}

/** The provider over OpenCode's own tool executors and server list. */
export function createProvider(tools: ToolList, servers: ServerList): Provider {
  async function stateOf(account: string): Promise<ServerState | undefined> {
    const name = serverName(account)
    const listed = await servers.list().catch(() => ({ data: [] as readonly ServerState[] }))
    return listed.data.find((entry) => entry.name === name)
  }

  return {
    async run(call, tool, input) {
      const server = serverName(call.account)
      call.signal.throwIfAborted()
      const executor = (await tools.list()).find((entry) => entry.id === toolID(server, tool))
      // A cancellation can land while the list is in flight, before any executor exists to abort.
      call.signal.throwIfAborted()
      if (executor === undefined) throw await unreachable(tool, server, await stateOf(call.account))
      try {
        return await executor.execute(input, toolContext(call))
      } catch (error) {
        if (call.signal.aborted) throw error
        const state = await stateOf(call.account)
        if (state?.status.status === "needs_auth") throw new ToolError("NEEDS_SIGN_IN", `${server} refused the call and needs a sign-in`, signInNext(server))
        throw failureOf(tool, call.account, server, error)
      }
    },

    async offers(account, tool) {
      const server = serverName(account)
      return (await tools.list()).some((entry) => entry.id === toolID(server, tool))
    },
  }
}
