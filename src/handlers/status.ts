/**
 * `status`: what a person and an app read before anything else. It carries no content and no credential.
 *
 * The contract's `statusAnswer` assembles the whole answer from the manifest, the two versions, the account states, the
 * problems setup recorded and the agents whose rules no longer match. The handler keeps no state of its own: the agent
 * list comes from the call, which `register` fills from its own registration, and an unreadable agent list is answered
 * as `{ ok: false, error }`, which `statusAnswer` turns into a problem. Every status list also goes to the contract's
 * account recorder, which writes the one event for an account whose state changed and none for one that repeats.
 */
import {
  accountStatuses,
  redactReason,
  STATUS_SCHEMA,
  statusAnswer,
  type AccountSignal,
  type AccountTelemetry,
} from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { EMPTY } from "./shared.ts"
import { signInNext } from "../provider/errors.ts"
import { serverName } from "../provider/mcp.ts"
import type { HandlerRuntime } from "./index.ts"

/** `status`: name, version, host, state, one entry per alias, unguarded agents and a next step. */
export function statusHandler(runtime: HandlerRuntime, accountEvents: AccountTelemetry): MethodHandler {
  return {
    description: "Read the plugin's version, OpenCode host, every account alias and any next step.",
    input: EMPTY,
    output: STATUS_SCHEMA,
    async run(_input, call) {
      const aliases = runtime.accounts.map((account) => account.alias)
      const problems = [...runtime.accountProblems]

      // An unreadable MCP server list is unknown, never zero: every alias is an error, not silently ready or missing.
      let signals: Readonly<Record<string, AccountSignal>> = {}
      try {
        signals = await runtime.provider.signals(aliases)
      } catch (error) {
        const reason = redactReason(error instanceof Error ? error.message : String(error))
        problems.push(reason)
        const failed: Record<string, AccountSignal> = {}
        for (const alias of aliases) failed[alias] = { state: "error", reason }
        signals = failed
      }

      const accounts = accountStatuses(runtime.accounts, signals)
      accountEvents.record(
        accounts.filter((account) => account.reason !== "the server is still connecting"),
        {
          traceparent: call.traceparent,
          ...(call.tracestate === undefined ? {} : { tracestate: call.tracestate }),
        },
      )
      for (const account of accounts) {
        if (account.reason === "the server is still connecting") {
          problems.push(`${account.alias}: the server is still connecting. Ask again in a few seconds.`)
        }
      }
      const answer = statusAnswer({
        manifest: runtime.manifest,
        version: runtime.version,
        hostVersion: runtime.hostVersion,
        accounts,
        problems,
        unguardedAgents: await call.unguardedAgents(),
      })
      // An alias with a configured API key has no sign-in to open.
      const waiting = runtime.accounts.find(
        ({ alias, profile }) => signals[alias]?.state === "needs_sign_in" && profile?.credential === undefined && profile?.apiKeyEnv === undefined,
      )
      return answer.state === "needs_sign_in" && waiting !== undefined ? { ...answer, nextStep: signInNext(serverName(waiting.alias)) } : answer
    },
  }
}
