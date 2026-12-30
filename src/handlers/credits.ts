/**
 * `credits`: the account's OpenRouter credit balance, as the contract's `metric` snapshot.
 *
 * A dashboard reads this through the `openrouter.credits` source, and an agent may read the same snapshot directly. One
 * `get-credits` read names the credit purchased and the credit used; the metric's value is what remains, which is the
 * one number a person watches before a paid call. The read is free: OpenRouter does not bill it.
 *
 * The answer carries no key, no label and no account id: the tool reports two numbers, and only the derived remainder is
 * published. A read that names no balance is `UNAVAILABLE` rather than a metric of zero, because an unknown balance is
 * not an exhausted one. Nothing here is trusted: the vendor's figures are data.
 */
import { TRUST } from "@we-the-rebel-alliance/plugin-contract/events"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { outputValidator } from "@we-the-rebel-alliance/plugin-contract/outputs"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { answerData, number } from "../provider/answer.ts"
import { ToolError } from "../provider/errors.ts"
import type { HandlerRuntime } from "./index.ts"
import { sourceOf } from "./shared.ts"
const METRIC = outputValidator("metric")?.jsonSchema()
if (METRIC === undefined) throw new Error("the contract has no metric output")

/** The snapshot envelope the consumer checks: the account, the metric, the read's moment and the trust mark. */
const SNAPSHOT: JsonSchema = {
  type: "object",
  properties: {
    account: { type: "string", minLength: 1 },
    data: METRIC,
    asOf: { type: "string" },
    trust: { type: "string", const: TRUST },
  },
  required: ["account", "data", "asOf", "trust"],
  additionalProperties: false,
}

/** The input: the source this snapshot belongs to. The register adds `account`. */
const INPUT: JsonSchema = {
  type: "object",
  properties: {
    source: { type: "string", description: "The source to read; only credits." },
  },
  additionalProperties: false,
}

const DESCRIPTION =
  "Read this OpenRouter account's credit balance as a metric snapshot: the credit remaining in US dollars, and the " +
  "purchased and used totals behind it. It makes one free credits read, and it answers the `metric` snapshot a " +
  "dashboard binds to the `openrouter.credits` source."

/**
 * Two decimals, as a money figure reads. Rounding is done on the decimal text rather than by multiplying by 100, so a
 * very large vendor figure stays a finite number instead of overflowing to `Infinity`, and a value that is still not
 * finite (which `number()` never passes) reads as zero rather than as `null`.
 */
const money = (value: number): number => {
  const rounded = Number(value.toFixed(2))
  return Number.isFinite(rounded) ? rounded : 0
}

/** What one credits answer holds: the two totals, when the vendor names both. */
interface Totals {
  readonly purchased: number
  readonly used: number
}

/** The totals `get-credits` reports, or undefined when the answer names one and not the other. */
function totalsOf(answer: unknown): Totals | undefined {
  const data = answerData(answer)
  if (data === undefined) return undefined
  const purchased = number(data.total_credits)
  const used = number(data.total_usage)
  return purchased === undefined || used === undefined ? undefined : { purchased, used }
}

interface CreditsDeps {
  readonly runtime: HandlerRuntime
  /** The clock a snapshot's `asOf` reads; tests fix it. */
  readonly now: () => number
}

/** `credits`: the account's credit balance as a `metric` snapshot. */
export function creditsHandler(deps: CreditsDeps) {
  return {
    description: DESCRIPTION,
    input: INPUT,
    output: SNAPSHOT,
    async run(input: Readonly<Record<string, unknown>>, call: MethodCall) {
      sourceOf(input, "credits")
      const answer = await deps.runtime.tools.run(call, "get-credits", {})
      const totals = totalsOf(answer)
      if (totals === undefined) {
        throw new ToolError(
          "UNAVAILABLE",
          "OpenRouter's get-credits answered no balance",
          "Read the account's status, then try again; the key's own limits are in get-current-key.",
        )
      }
      const remaining = money(Math.max(totals.purchased - totals.used, 0))
      return {
        account: call.account,
        data: {
          label: "Credit remaining",
          value: remaining,
          unit: "USD",
          delta: { value: money(totals.used), direction: "down" as const },
        },
        asOf: new Date(deps.now()).toISOString(),
        trust: TRUST,
      }
    },
  }
}
