/**
 * The handler table: one entry per method the plugin itself registers, by the method's name.
 *
 * Pass-through MCP tools have no handler here: OpenRouter's server owns them, and the manifest declares each one as an
 * `mcp:<tool>` row for its class and access rule. A handler says what one method looks like and does the work; the
 * contract's `register` adds the account selector, the doors, the permission assertions and the answer checks.
 *
 * The spend actions are the exception to pass-through: their previews are the plugin's own reads, and their commits run
 * one vendor tool each, once, after a person confirmed the plan. The runner is the only thing that reaches OpenRouter,
 * and only a commit uses it.
 */
import { createAccountTelemetry, type AccountProfile } from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { HandlerTable } from "@we-the-rebel-alliance/plugin-contract/register"
import type { AccountListEntry } from "../accounts.ts"
import type { Provider as McpProvider } from "../provider/mcp.ts"
import type { Provider as ToolProvider } from "../provider/tools.ts"
import { accountsHandler } from "./accounts.ts"
import { creditsHandler } from "./credits.ts"
import { mediaHandlers } from "./media.ts"
import { probeHandler } from "./probe.ts"
import { sendHandlers } from "./send.ts"
import { sourcesHandlers } from "./sources.ts"
import { statusHandler } from "./status.ts"

/** The plugin state the handlers may read, built once in `setup`. */
export interface HandlerRuntime {
  /** The manifest the plugin runs with. */
  readonly manifest: Manifest
  /** The installed package's version, which `status` reports. */
  readonly version: string
  /** The OpenCode release the plugin runs on, read once in `setup`. */
  readonly hostVersion: string
  /** The accounts the options declare, in their order. */
  readonly accounts: readonly AccountProfile[]
  /** What registering the accounts could not do, one redacted line each. */
  readonly accountProblems: readonly string[]
  /** OpenCode's live MCP server list, and the contract signal it maps to. */
  readonly provider: McpProvider
  /** OpenCode's live tool executors, which run one vendor tool for one alias. Only a commit calls it. */
  readonly tools: ToolProvider
  /** Optional non-secret connection details reader for `accounts_list`. */
  readonly accountDetails?: ((alias: string) => Promise<AccountListEntry>) | undefined
}

/** Every method's handler. The account recorder is built once here, so a state that repeats writes no event. */
export function handlersFor(runtime: HandlerRuntime): HandlerTable {
  const accountEvents = createAccountTelemetry(runtime.manifest, { version: runtime.version })
  return {
    status: statusHandler(runtime, accountEvents),
    accounts_list: accountsHandler(runtime),
    probe: probeHandler(runtime),
    ...mediaHandlers(runtime),
    ...sendHandlers(runtime),
    credits: creditsHandler({ runtime, now: () => Date.now() }),
    ...sourcesHandlers({ runtime, now: () => Date.now() }),
  }
}
