/**
 * The plumbing every preview-then-commit spend action shares (contract §8).
 *
 * A preview writes nothing and calls neither OpenRouter nor its MCP server: it checks the person's input with the same
 * functions the commit uses and answers the exact call the commit will make, the account it runs as, what it reaches,
 * what changes and what it costs. The register mints the single-use `planId` from that answer.
 *
 * The commit takes only `{ planId }`, so the register resolves the account from the plan it kept, and every commit
 * re-validates the plan's own values before it sends anything: a plan another method answered, a plan made for another
 * alias, or a plan whose values no longer pass the vendor's schema is refused instead of run. Only the account the plan
 * was made for reaches OpenRouter, and a spending call happens exactly once.
 */
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { refusal, RegisterError, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { plain } from "./validate.ts"

/** The most characters one `changes` line may take: the contract's own plan answer bound. */
const CHANGE_MAX = 500

/** The most parties one preview may name. */
const REACHES_MAX = 20

/** The account every spend action spends from, on the plan's own terms: the plan names it, never the commit. */
export const TRUST = "untrusted" as const

/**
 * One `changes` line, cut to the contract's bound. A cut line ends in `...`, so a reader sees that a value was
 * shortened rather than mistaking the cut for the whole value.
 */
function changeLine(value: string): string {
  const oneLine = value.replace(/\s+/g, " ").trim()
  if (oneLine.length <= CHANGE_MAX) return oneLine
  return `${oneLine.slice(0, CHANGE_MAX - 3).replace(/[ ,;:]+$/, "")}...`
}

/** Every `changes` line, each cut to the contract's bound, with an empty line dropped. */
function changesOf(...lines: readonly string[]): string[] {
  return lines.filter((line) => line.trim() !== "").map(changeLine)
}

/** A party a change reaches, on the scheme-qualified form a preview names. */
interface Party {
  readonly id: string
  readonly label?: string
}

/** A preview's whole answer, as the register stores it and the commit reads it back. */
export interface PlanAnswer {
  readonly method: string
  readonly output: Record<string, unknown>
  /** The account the plan was made for, which the answer repeats so `act` checks it. */
  readonly account: string
  readonly reaches?: readonly Party[]
  readonly changes: readonly string[]
  readonly cost: string
  readonly trust: typeof TRUST
  /** The vendor tool input the commit sends, checked by the preview and re-checked by the commit. */
  readonly request: Record<string, unknown>
}

/** A preview's answer for one commit. */
export function planAnswer(
  method: string,
  output: Record<string, unknown>,
  changes: readonly string[],
  cost: string,
  request: Record<string, unknown>,
  reaches: readonly Party[] = [],
): PlanAnswer {
  const account = typeof output.account === "string" ? output.account : ""
  return {
    method,
    output,
    account,
    ...(reaches.length === 0 ? {} : { reaches: reaches.slice(0, REACHES_MAX) }),
    changes: changesOf(...changes),
    cost,
    trust: TRUST,
    request,
  }
}

/**
 * One commit's request, re-checked from the plan: the preview's own checks run again on the plan's values, and a value
 * they now refuse is a `PLAN_INVALID` rather than an input error. The commit takes only `{ planId }`, so a refusal here
 * is never the caller's input: the plan was edited after the preview, and the person confirmed a different call.
 */
export function rechecked(
  check: (input: Readonly<Record<string, unknown>>) => Record<string, unknown>,
  plan: PlanAnswer,
  method: string,
): Record<string, unknown> {
  try {
    return check(plan.request)
  } catch (error) {
    if (error instanceof RegisterError && error.refusal.code === "INPUT_INVALID") throw planRefusal(method)
    throw error
  }
}

/** The plan answer's schema: the commit that runs it, the output a person sees, and the confirm fields §8 names. */
export function planSchema(output: JsonSchema): JsonSchema {
  return {
    type: "object",
    properties: {
      method: { type: "string", minLength: 1 },
      output,
      account: { type: "string", minLength: 1 },
      reaches: {
        type: "array",
        maxItems: REACHES_MAX,
        items: {
          type: "object",
          properties: { id: { type: "string", minLength: 1, maxLength: 320 }, label: { type: "string", maxLength: 200 } },
          required: ["id"],
          additionalProperties: false,
        },
      },
      changes: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: CHANGE_MAX } },
      cost: { type: "string" },
      trust: { type: "string", enum: [TRUST] },
      request: { type: "object" },
    },
    required: ["method", "output", "account", "changes", "cost", "trust", "request"],
    additionalProperties: false,
  }
}

/** A commit's answer: the account, the action's own output, and the contract's untrusted mark. */
export function commitSchema(output: JsonSchema): JsonSchema {
  return {
    type: "object",
    properties: { account: { type: "string", minLength: 1 }, output, trust: { type: "string", enum: [TRUST] } },
    required: ["account", "output", "trust"],
    additionalProperties: false,
  }
}

/** The refusal a plan the commit did not get from its own preview earns. */
function planRefusal(method: string): RegisterError {
  return new RegisterError(
    refusal("PLAN_INVALID", `the stored plan is not the one ${method}'s preview answered`, `Call the planning method again, then commit the new planId.`),
  )
}

/**
 * One commit's plan, checked: it names this commit, its output names the account the commit runs as, and it carries the
 * vendor tool input the preview kept. A direct call cannot forge one, because the register keeps the preview's own
 * answer and never accepts a plan from the caller.
 */
export function plannedPlan(call: Pick<MethodCall, "account" | "plan">, method: string): PlanAnswer {
  const answer = plain(call.plan) ? call.plan : undefined
  if (answer === undefined || answer.method !== method) throw planRefusal(method)
  const output = plain(answer.output) ? answer.output : undefined
  const request = plain(answer.request) ? answer.request : undefined
  if (output === undefined || request === undefined) throw planRefusal(method)
  const planned = output.account
  if (planned !== call.account) {
    throw new RegisterError(
      refusal(
        "PLAN_INVALID",
        `the plan ${method} kept was made for ${typeof planned === "string" ? planned : "no account"}, not ${call.account}`,
        `Plan the call again as ${call.account}, then commit the planId it answers.`,
      ),
    )
  }
  const changes = Array.isArray(answer.changes) ? (answer.changes as readonly unknown[]) : []
  const reaches = Array.isArray(answer.reaches) ? (answer.reaches as readonly Party[]) : []
  return {
    method,
    output,
    account: call.account,
    changes: changes.filter((line): line is string => typeof line === "string"),
    cost: typeof answer.cost === "string" ? answer.cost : "",
    trust: TRUST,
    request,
    ...(reaches.length === 0 ? {} : { reaches }),
  }
}


/**
 * Tell every app that a source the action applies to changed. A spend changes the account's credit, so a dashboard
 * reading `openrouter.credits` refreshes. The nudge carries no content, and it is best effort: the vendor call has
 * already happened, so a refused nudge is not a failed spend and an app's next read is the truth.
 */
export async function nudge(call: MethodCall, manifest: Manifest, action: string, reason: string): Promise<void> {
  const sources = manifest.actions.find((entry) => entry.id === action)?.appliesTo?.sources ?? []
  for (const capability of sources) {
    await call.bus.emit("changed", { capability, account: call.account, reason: reason.slice(0, 160) })
  }
}
