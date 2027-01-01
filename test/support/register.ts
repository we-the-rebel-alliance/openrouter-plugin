/**
 * The real `register`, driven through its own doors by a test.
 *
 * `register` is the contract's one entry: it checks the manifest against the handler table, installs the RPC door and
 * the access rules, and hands every call its account, bus and plan. A test that only calls a handler by hand cannot see
 * what a host sees: the plan the register mints, the answer schema it checks after the handler returns, or a grant it
 * verifies. This harness is the smallest host that does see them: it records the RPC handlers and tool registrations
 * `register` installs and answers the session, agent and permission calls a real host would answer.
 *
 * Nothing here calls OpenRouter. The vendor is the fake in `handlers.ts`, at the same boundary.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import type { InstalledManifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { register } from "@we-the-rebel-alliance/plugin-contract/register"
import { handlersFor, type HandlerRuntime } from "../../src/handlers/index.ts"
import { manifest, packageName, version } from "../../src/manifest.ts"
import { OPTIONS } from "./handlers.ts"

/** One RPC call's outcome: the answer, or the refusal the handler returned as an error. */
type RpcResult = unknown

/** A refusal the RPC door returned, as the host transports it: an error carrying the contract's code and next step. */
interface RpcFailure extends Error {
  readonly code: string
  readonly data: { readonly code: string; readonly next: string }
}

/** The RPC call context a real host passes beside the envelope. */
interface RpcCall {
  readonly signal: AbortSignal
  error(type: "failed", message: string, data: { readonly code: string; readonly next: string }): unknown
}

/** One method the register installed, keyed by its name. */
type RpcHandler = (raw: unknown, call: RpcCall) => Promise<RpcResult>

/** One permission assertion the register made, with the method action and resources it named. */
export interface AssertionRecord {
  readonly sessionID: string
  readonly agent?: string
  readonly action: string
  readonly resources: readonly string[]
  readonly save?: readonly string[]
  readonly metadata?: { readonly required?: unknown; readonly input?: unknown }
}

/** One agent tool the register installed, as much as this harness calls. */
interface RegisteredTool {
  readonly name: string
  execute(input: unknown, context: unknown): Promise<{ readonly output?: unknown; readonly content?: string }>
}

/** One host-owned raw tool exposed to the plugin's tool transform, such as an MCP server tool. */
export interface HostRawTool {
  readonly id: string
  readonly name?: string
  readonly options?: { readonly permission?: string | undefined } | undefined
  execute(input: unknown, context: unknown): Promise<unknown>
}

interface GuardEvent {
  readonly sessionID: string
  readonly agent?: string | undefined
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: Record<string, unknown> | undefined
  readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string } | undefined
  effect: "allow" | "ask" | "deny"
  message?: string | undefined
}

/** What a registered plugin offers a test: the doors, the installed manifest and a disposer. */
export interface Registered {
  readonly installed: InstalledManifest
  readonly handlers: Readonly<Record<string, RpcHandler>>
  /** Every bus event the plugin emitted, in order. */
  readonly emitted: readonly { readonly event: string; readonly data: Record<string, unknown> }[]
  /** Every permission assertion the doors made, in order. */
  readonly assertions: readonly AssertionRecord[]
  /** Run every installed evaluate hook over one permission event, as the host does. */
  evaluate(event: GuardEvent): Promise<void>
  /** Call one method as a host's RPC door does, throwing the refusal an `error` result carries. */
  call(method: string, input: Readonly<Record<string, unknown>>, options?: {
    readonly sessionID?: string
    readonly grant?: string
    readonly consumer?: string
  }): Promise<Record<string, unknown>>
  /** Call one installed agent tool (or Code Mode entry) as the host does, returning its output. */
  invokeTool(method: string, input: Readonly<Record<string, unknown>>, options?: {
    readonly sessionID?: string
    readonly codemode?: boolean
  }): Promise<unknown>
  dispose(): Promise<void>
}

/** Options for the synthetic host: the permission answer and the session rules it evaluates. */
export interface RegisteredOptions {
  /** Called for every `ctx.permission.assert`; resolving is an approved ask, throwing is a refusal. */
  readonly permission?: (input: AssertionRecord) => void | Promise<void>
  /** The session and agent rules; default allow the plugin namespace. */
  readonly rules?: readonly PermissionRule[]
  /** Plugin options this registration runs with; default the fixture's two-alias options. */
  readonly pluginOptions?: Readonly<Record<string, unknown>>
  /** Host-owned raw tools offered through `ctx.tool.list()` and wrapped by the registered MCP guard. */
  readonly hostTools?: readonly HostRawTool[] | undefined
}

/** The refusal a `rpc.error` call carries, transported as a thrown error. */
function failureOf(message: string, code: string): RpcFailure {
  const failure = new Error(message) as RpcFailure & { data: { code: string; next: string } }
  const next = /Next step: (.*)$/u.exec(message)?.[1] ?? ""
  Object.assign(failure, { code, data: { code, next } })
  return failure
}

/** The register context the plugin's own setup would build, answered without a live OpenCode. */
function contextFor(
  runtime: HandlerRuntime,
  sink: {
    emitted: { event: string; data: Record<string, unknown> }[]
    handlers: Record<string, RpcHandler>
    tools: Record<string, RegisteredTool>
    assertions: AssertionRecord[]
    hooks: ((event: GuardEvent) => void | Promise<void>)[]
  },
  options: RegisteredOptions,
) {
  const permissions = options.rules ?? [{ action: "openrouter.*", resource: "*", effect: "allow" as const }]
  const session = { agent: "build", permissions }
  const dataRoot = mkdtempSync(join(tmpdir(), "openrouter-register-"))
  return {
    dataRoot,
    context: {
      options: options.pluginOptions ?? OPTIONS,
      app: { version: "2.6.7" },
      agent: {
        async list() {
          return { data: [] }
        },
        async get() {
          return { data: { permissions } }
        },
        async transform() {
          return { dispose: async () => undefined }
        },
      },
      session: {
        async get() {
          return session
        },
      },
      permission: {
        async assert(input: AssertionRecord) {
          sink.assertions.push(input)
          if (options.permission !== undefined) await options.permission(input)
          return undefined
        },
        async hook(name: "evaluate", callback: (event: GuardEvent) => void | Promise<void>) {
          if (name === "evaluate") sink.hooks.push(callback)
          return { dispose: async () => undefined }
        },
      },
      tool: {
        async transform(callback: (editor: {
          namespace(namespace: unknown): void
          add(tool: RegisteredTool): void
          list(): readonly HostRawTool[]
          update(id: string, update: (tool: HostRawTool) => HostRawTool | void): void
        }) => void) {
          const hostTools = options.hostTools ?? []
          callback({
            namespace() {},
            add(tool) {
              sink.tools[tool.name] = tool
            },
            list: () => hostTools,
            update(id, update) {
              const at = hostTools.findIndex((entry) => entry.id === id)
              const current = hostTools[at]
              if (at >= 0 && current !== undefined) {
                const updated = update(current)
                if (updated !== undefined) (hostTools as HostRawTool[])[at] = updated
              }
            },
          })
          return { dispose: async () => undefined }
        },
        async list() {
          return options.hostTools ?? []
        },
      },
      rpc: {
        async register(_definition: unknown, handlers: Readonly<Record<string, RpcHandler>>) {
          Object.assign(sink.handlers, handlers)
          return {
            events: {
              async emit(event: string, data: unknown) {
                sink.emitted.push({ event, data: (data ?? {}) as Record<string, unknown> })
              },
            },
            async dispose() {
              return undefined
            },
          }
        },
      },
    },
    runtime,
  }
}

/** Register the plugin's real handler table and return what a host can reach. */
export async function registered(
  runtime: HandlerRuntime,
  wiring?: Parameters<typeof register>[3],
  options: RegisteredOptions = {},
): Promise<Registered> {
  const sink = {
    emitted: [] as { event: string; data: Record<string, unknown> }[],
    handlers: {} as Record<string, RpcHandler>,
    tools: {} as Record<string, RegisteredTool>,
    assertions: [] as AssertionRecord[],
    hooks: [] as ((event: GuardEvent) => void | Promise<void>)[],
  }
  const { context, dataRoot } = contextFor(runtime, sink, options)
  const registration = await register(context, manifest, handlersFor(runtime), wiring)
  const installed: InstalledManifest = {
    package: packageName,
    version,
    directory: new URL("../..", import.meta.url).pathname,
    manifest,
    hash: manifestHash(manifest),
  }
  return {
    installed,
    handlers: sink.handlers,
    emitted: sink.emitted,
    assertions: sink.assertions,
    async evaluate(event) {
      for (const hook of sink.hooks) await hook(event)
    },
    async call(method, input, callOptions = {}) {
      const handler = sink.handlers[method]
      if (handler === undefined) throw new Error(`register installed no method ${method}`)
      const signal = new AbortController().signal
      const envelope = {
        sessionID: callOptions.sessionID ?? "ses_register",
        input,
        ...(callOptions.grant === undefined ? {} : { grant: callOptions.grant }),
        ...(callOptions.consumer === undefined ? {} : { consumer: callOptions.consumer }),
      }
      const result = await handler(envelope, {
        signal,
        error(_type, message, data) {
          return failureOf(message, data.code)
        },
      })
      if (result instanceof Error) throw result
      return (result ?? {}) as Record<string, unknown>
    },
    async invokeTool(method, input, toolOptions = {}) {
      const tool = sink.tools[method]
      if (tool === undefined) throw new Error(`register installed no tool ${method}`)
      const result = await tool.execute(input, {
        sessionID: toolOptions.sessionID ?? "ses_register",
        agent: "build",
        messageID: "msg_test",
        id: `call_${method}`,
        signal: new AbortController().signal,
        progress: async () => undefined,
        codemode: toolOptions.codemode ?? false,
      })
      return result.output
    },
    async dispose() {
      await registration.dispose()
      rmSync(dataRoot, { recursive: true, force: true })
    },
  }
}

/** A grant store a test can replay: it records every `jti` it consumed and refuses a second. */
export function grantStore() {
  const used = new Set<string>()
  return {
    used,
    store: {
      async consume(claims: { readonly jti: string }) {
        if (used.has(claims.jti)) return false
        used.add(claims.jti)
        return true
      },
    },
  }
}
