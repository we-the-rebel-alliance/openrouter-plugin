/**
 * The real `register`, driven through its own doors by a test.
 *
 * `register` is the contract's one entry: it checks the manifest against the handler table, installs the RPC door and
 * the access rules, and hands every call its account, bus and plan. A test that only calls a handler by hand cannot see
 * what a host sees: the plan the register mints, the answer schema it checks after the handler returns, or a grant it
 * verifies. This harness is the smallest host that does see them: it records the RPC handlers `register` installs and
 * answers the session, agent and permission calls a real host would answer.
 *
 * Nothing here calls OpenRouter. The vendor is the fake in `handlers.ts`, at the same boundary.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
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

/** What a registered plugin offers a test: the RPC handlers, the installed manifest and a disposer. */
export interface Registered {
  readonly installed: InstalledManifest
  readonly handlers: Readonly<Record<string, RpcHandler>>
  /** Every bus event the plugin emitted, in order. */
  readonly emitted: readonly { readonly event: string; readonly data: Record<string, unknown> }[]
  /** Call one method as a host's RPC door does, throwing the refusal an `error` result carries. */
  call(method: string, input: Readonly<Record<string, unknown>>, options?: {
    readonly sessionID?: string
    readonly grant?: string
    readonly consumer?: string
  }): Promise<Record<string, unknown>>
  dispose(): Promise<void>
}

/** The refusal a `rpc.error` call carries, transported as a thrown error. */
function failureOf(message: string, code: string): RpcFailure {
  const failure = new Error(message) as RpcFailure & { data: { code: string; next: string } }
  const next = /Next step: (.*)$/u.exec(message)?.[1] ?? ""
  Object.assign(failure, { code, data: { code, next } })
  return failure
}

/** The register context the plugin's own setup would build, answered without a live OpenCode. */
function contextFor(runtime: HandlerRuntime, sink: { emitted: { event: string; data: Record<string, unknown> }[]; handlers: Record<string, RpcHandler> }) {
  const permissions = [{ action: "openrouter.*", resource: "*", effect: "allow" as const }]
  const session = { agent: "build", permissions }
  const dataRoot = mkdtempSync(join(tmpdir(), "openrouter-register-"))
  return {
    dataRoot,
    context: {
      options: OPTIONS,
      app: { version: "2.6.4" },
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
        async assert() {
          return undefined
        },
        async hook() {
          return { dispose: async () => undefined }
        },
      },
      tool: {
        async transform() {
          return { dispose: async () => undefined }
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
export async function registered(runtime: HandlerRuntime, wiring?: Parameters<typeof register>[3]): Promise<Registered> {
  const sink = { emitted: [] as { event: string; data: Record<string, unknown> }[], handlers: {} as Record<string, RpcHandler> }
  const { context, dataRoot } = contextFor(runtime, sink)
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
    async call(method, input, options = {}) {
      const handler = sink.handlers[method]
      if (handler === undefined) throw new Error(`register installed no method ${method}`)
      const signal = new AbortController().signal
      const envelope = {
        sessionID: options.sessionID ?? "ses_register",
        input,
        ...(options.grant === undefined ? {} : { grant: options.grant }),
        ...(options.consumer === undefined ? {} : { consumer: options.consumer }),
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
