/**
 * `accounts_list`: every configured OpenRouter account alias, in the options' order, without mutating active credentials.
 */
import { TRUST } from "@we-the-rebel-alliance/plugin-contract/events"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { refusal, RegisterError, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import type { AccountListEntry } from "../accounts.ts"
import { serverName } from "../provider/mcp.ts"
import type { HandlerRuntime } from "./index.ts"
import { EMPTY } from "./shared.ts"

/** Strict answer schema for `accounts_list`. */
export const ACCOUNTS_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    accounts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          account: { type: "string", minLength: 1 },
          server: { type: "string", minLength: 1 },
          integrationID: { type: "string", minLength: 1 },
          credentialID: { type: "string", minLength: 1 },
          label: { type: "string", minLength: 1 },
          active: { type: "boolean" },
        },
        required: ["account", "server", "active"],
        additionalProperties: false,
      },
    },
    trust: { type: "string", enum: ["untrusted"] },
  },
  required: ["accounts", "trust"],
  additionalProperties: false,
}

async function entryFor(runtime: HandlerRuntime, alias: string): Promise<AccountListEntry> {
  if (runtime.accountDetails !== undefined) return runtime.accountDetails(alias)
  const server = serverName(alias)
  const entry = await runtime.provider.server(server).catch(() => undefined)
  const integrationID = typeof entry?.integrationID === "string" && entry.integrationID !== "" ? entry.integrationID : undefined
  return {
    account: alias,
    server,
    ...(integrationID === undefined ? {} : { integrationID }),
    active: entry?.status.status === "connected",
  }
}

/** `accounts_list`: list every configured alias with its server, non-secret connection details and active state. */
export function accountsHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description: "List every configured OpenRouter account alias with its server, non-secret connection details and whether its sign-in is active.",
    input: EMPTY,
    output: ACCOUNTS_SCHEMA,
    async run(input) {
      if (typeof input !== "object" || input === null || Array.isArray(input)) {
        throw new RegisterError(refusal("INPUT_INVALID", "accounts_list input must be an object", "Pass {} with no extra fields."))
      }
      const extra = Object.keys(input)
      if (extra.length > 0) {
        throw new RegisterError(refusal("INPUT_INVALID", `accounts_list takes no input fields; remove ${extra.join(", ")}`, "Pass {} with no extra fields."))
      }
      const accounts = await Promise.all(runtime.accounts.map((profile) => entryFor(runtime, profile.alias)))
      return { accounts, trust: TRUST }
    },
  }
}
