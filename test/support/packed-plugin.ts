/**
 * Load a packed plugin entry (`dist/index.js`) through its exported `Plugin.define` setup.
 *
 * The context is the same minimal host surface `test/support/register.ts` provides, with a counted deterministic
 * provider double at the documented OpenCode `tool.list` and `mcp.list` boundary. No network, real MCP server,
 * credential or paid provider call is used. This proves the packed bytes, not the TypeScript sources.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import type { PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import { COUNTED_OPTIONS, countedExecutors, type CountedStandIn } from "./counted-provider.ts"

/** The one method the packed tool executors use, shared by the counted double and a synthetic fixture double. */
export interface PackedToolRunner {
  run(account: string, tool: string, input: Readonly<Record<string, unknown>>): { readonly output?: unknown }
}

/** One permission assertion the packed plugin made. */
export interface PackedAssertion {
  readonly sessionID: string
  readonly agent?: string | undefined
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: { readonly required?: unknown; readonly input?: unknown } | undefined
}

interface RpcFailure extends Error {
  readonly code: string
  readonly data: { readonly code: string; readonly next: string }
}

interface RpcCall {
  readonly signal: AbortSignal
  error(type: "failed", message: string, data: { readonly code: string; readonly next: string }): unknown
}

type RpcHandler = (raw: unknown, call: RpcCall) => Promise<unknown>

interface RegisteredTool {
  readonly name: string
  execute(input: unknown, context: unknown): Promise<{ readonly output?: unknown }>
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

function failureOf(message: string, code: string): RpcFailure {
  const failure = new Error(message) as RpcFailure
  const next = /Next step: (.*)$/u.exec(message)?.[1] ?? ""
  Object.assign(failure, { code, data: { code, next } })
  return failure
}

/** What one packed plugin instance exposes to a test. */
export interface PackedPlugin {
  readonly assertions: readonly PackedAssertion[]
  readonly emitted: readonly { readonly event: string; readonly data: Record<string, unknown> }[]
  readonly skills: readonly unknown[]
  call(method: string, input: Readonly<Record<string, unknown>>, options?: { readonly sessionID?: string }): Promise<Record<string, unknown>>
  invokeTool(method: string, input: Readonly<Record<string, unknown>>, options?: { readonly sessionID?: string; readonly codemode?: boolean }): Promise<unknown>
  dispose(): Promise<void>
}

/** Options for one packed plugin load. */
export interface PackedOptions {
  readonly permission?: (assertion: PackedAssertion) => void | Promise<void>
  readonly rules?: readonly PermissionRule[]
  readonly access?: "all" | "ask-changes" | "read-only"
  /** An explicit isolated test data root, shared only by named restart workers. Defaults to a fresh temporary root. */
  readonly dataHome?: string | undefined
}

interface PluginDefinition {
  readonly id: string
  setup(context: unknown): unknown
}

/** Load and register a packed package directory's `dist/index.js` with a deterministic provider double. */
export async function registeredPacked(packageDirectory: string, standIn: PackedToolRunner, options: PackedOptions = {}): Promise<PackedPlugin> {
  const module = (await import(`${pathToFileURL(join(packageDirectory, "dist", "index.js")).href}?instance=${Date.now()}-${Math.random()}`)) as {
    readonly default?: PluginDefinition
  }
  const plugin = module.default
  if (plugin === undefined || typeof plugin.setup !== "function") throw new Error(`${packageDirectory} exports no Plugin.define value`)

  const assertions: PackedAssertion[] = []
  const emitted: { event: string; data: Record<string, unknown> }[] = []
  const handlers: Record<string, RpcHandler> = {}
  const pluginTools: Record<string, RegisteredTool> = {}
  const skills: unknown[] = []
  const hooks: ((event: GuardEvent) => void | Promise<void>)[] = []
  const rules = options.rules ?? [{ action: "openrouter.*", resource: "*", effect: "allow" as const }]
  const session = { agent: "build", permissions: rules }
  const mcpServers = new Map<string, unknown>()
  const pluginOptions = { ...COUNTED_OPTIONS, access: options.access ?? "all" }
  const previousDataHome = process.env.XDG_DATA_HOME
  const ownDataHome = options.dataHome === undefined
  const dataHome = options.dataHome ?? mkdtempSync(join(tmpdir(), "openrouter-packed-"))
  process.env.XDG_DATA_HOME = dataHome
  const restoreDataHome = () => {
    if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME
    else process.env.XDG_DATA_HOME = previousDataHome
    if (ownDataHome) rmSync(dataHome, { recursive: true, force: true })
  }
  const executors = countedExecutors(standIn as CountedStandIn, ["work", "personal"])

  const context = {
    options: pluginOptions,
    app: { version: "2.6.7" },
    agent: {
      async list() {
        return { data: [] }
      },
      async get() {
        return { data: { permissions: rules } }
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
      async assert(input: PackedAssertion) {
        assertions.push(input)
        if (options.permission !== undefined) await options.permission(input)
        return undefined
      },
      async hook(name: "evaluate", callback: (event: GuardEvent) => void | Promise<void>) {
        if (name === "evaluate") hooks.push(callback)
        return { dispose: async () => undefined }
      },
    },
    tool: {
      async list() {
        return executors
      },
      async transform(callback: (editor: {
        namespace(namespace: unknown): void
        add(tool: RegisteredTool): void
        list(): readonly RegisteredTool[]
        get(id: string): RegisteredTool | undefined
        update(id: string, update: (tool: RegisteredTool) => RegisteredTool): void
      }) => void) {
        callback({
          namespace() {
            return undefined
          },
          add(tool) {
            pluginTools[tool.name] = tool
          },
          list: () => [],
          get: (id) => pluginTools[id],
          update: (id, update) => {
            const existing = pluginTools[id]
            if (existing !== undefined) pluginTools[id] = update(existing)
          },
        })
        return { dispose: async () => undefined }
      },
    },
    mcp: {
      async list() {
        return {
          data: [
            { name: "openrouter-work", integrationID: "openrouter-work", status: { status: "connected" }, config: mcpServers.get("openrouter-work") },
            { name: "openrouter-personal", integrationID: "openrouter-personal", status: { status: "connected" }, config: mcpServers.get("openrouter-personal") },
          ],
        }
      },
      async transform(callback: (editor: {
        list(): readonly [string, unknown][]
        get(name: string): unknown
        set(name: string, config: unknown): void
        update(name: string, update: (config: Record<string, unknown>) => void): void
        remove(name: string): void
      }) => void) {
        const added = new Set<string>()
        callback({
          list: () => [...mcpServers.entries()],
          get: (name) => mcpServers.get(name),
          set: (name, config) => {
            mcpServers.set(name, config)
            added.add(name)
          },
          update: (name, update) => {
            const existing = mcpServers.get(name)
            if (existing !== undefined && typeof existing === "object" && existing !== null) {
              const copy = { ...(existing as Record<string, unknown>) }
              update(copy)
              mcpServers.set(name, copy)
            }
          },
          remove: (name) => {
            mcpServers.delete(name)
            added.delete(name)
          },
        })
        return {
          dispose: async () => {
            for (const name of added) mcpServers.delete(name)
          },
        }
      },
    },
    integration: {
      async transform(callback: (editor: {
        list(): readonly unknown[]
        get(name: string): unknown
        update(name: string, update: (integration: Record<string, unknown>) => void): void
        remove(name: string): void
        method: {
          list(name: string): readonly unknown[]
          update(method: Record<string, unknown>): void
          remove(name: string, method: unknown): void
        }
      }) => void) {
        callback({
          list: () => [],
          get: () => undefined,
          update: () => undefined,
          remove: () => undefined,
          method: { list: () => [], update: () => undefined, remove: () => undefined },
        })
        return { dispose: async () => undefined }
      },
      connection: {
        async active() {
          return undefined
        },
      },
    },
    skill: {
      async transform(callback: (editor: { add(skill: unknown): void }) => void) {
        callback({
          add(skill) {
            skills.push(skill)
          },
        })
        return { dispose: async () => undefined }
      },
    },
    rpc: {
      async register(_definition: unknown, installed: Readonly<Record<string, RpcHandler>>) {
        Object.assign(handlers, installed)
        return {
          events: {
            async emit(event: string, data: unknown) {
              emitted.push({ event, data: (data ?? {}) as Record<string, unknown> })
            },
          },
          async dispose() {
            return undefined
          },
        }
      },
    },
  }

  let cleanup: unknown
  try {
    cleanup = await plugin.setup(context)
  } catch (error) {
    restoreDataHome()
    throw error
  }
  const disposeSetup = typeof cleanup === "function" ? (cleanup as () => Promise<void> | void) : undefined
  return {
    assertions,
    emitted,
    skills,
    async call(method, input, callOptions = {}) {
      const handler = handlers[method]
      if (handler === undefined) throw new Error(`the packed plugin installed no method ${method}`)
      const signal = new AbortController().signal
      const envelope = { sessionID: callOptions.sessionID ?? "ses_packed", input }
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
      const tool = pluginTools[method]
      if (tool === undefined) throw new Error(`the packed plugin installed no tool ${method}`)
      const result = await tool.execute(input, {
        sessionID: toolOptions.sessionID ?? "ses_packed",
        agent: "build",
        messageID: "msg_packed",
        id: `call_${method}`,
        signal: new AbortController().signal,
        progress: async () => undefined,
        codemode: toolOptions.codemode ?? false,
      })
      return result.output
    },
    async dispose() {
      await disposeSetup?.()
      restoreDataHome()
      for (const hook of hooks.splice(0)) void hook
    },
  }
}
