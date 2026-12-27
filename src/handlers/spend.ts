/**
 * The plumbing every preview-then-commit spend action shares (contract §8).
 *
 * A preview writes nothing and calls neither OpenRouter nor its MCP server: it checks the person's input with the same
 * functions the commit uses and answers the exact call the commit will make, where that call goes, which private
 * payload fields and routing leave the machine, what it costs and its hard, measurable bound. Its cost is the
 * contract's unknown-price shape in vendor calls, never a zero-dollar placeholder. Everything the commit needs is in
 * the public answer; there is no hidden private request beside it. The register mints the single-use `planId` from
 * that answer.
 *
 * The commit takes only `{ planId }`, so the register resolves the account from the plan it kept, and every commit
 * re-validates the plan's own request, target, payload list, routing and bound before it sends anything: a plan another
 * method answered, a plan made for another alias, a plan whose values no longer pass the vendor's schema, or a plan
 * whose bound or target no longer matches the request is refused instead of run. Only the account the plan was made for
 * reaches OpenRouter, and a spending call happens at most once.
 */
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { refusal, RegisterError, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { answerData } from "../provider/answer.ts"
import { ToolError } from "../provider/errors.ts"
import { MCP_URL, serverName } from "../provider/mcp.ts"
import type { ToolResult } from "../provider/tools.ts"
import type { HandlerRuntime } from "./index.ts"
import { plain } from "./validate.ts"

/** The most characters one `changes` line may take: the contract's own plan answer bound. */
const CHANGE_MAX = 500

/** The most parties one preview may name. */
const REACHES_MAX = 20

/** The account every spend action spends from, on the plan's own terms: the plan names it, never the commit. */
export const TRUST = "untrusted" as const

/** The units a hard, measurable request bound may use. */
const BOUND_UNITS = ["images", "input_characters", "output_tokens", "video_seconds", "audio_bytes", "requests"] as const
type BoundUnit = (typeof BOUND_UNITS)[number]

/** The contract's unknown-price cost shape for a spending action, in vendor calls, never a zero-dollar amount. */
interface PlanCost {
  readonly kind: "unknown"
  readonly unit: "calls" | "credits"
  readonly limit?: number
  readonly estimate?: number
  readonly note?: string
}

/** One concise note for every preview's unknown-price cost. */
const PLAN_COST_NOTE = "OpenRouter's USD price is unknown at preview; one vendor call is bounded by spend_bound."

/** The unknown-price cost every OpenRouter preview answers on stock OpenCode. */
function planCost(): PlanCost {
  return { kind: "unknown", unit: "calls", limit: 1, note: PLAN_COST_NOTE }
}

/** The largest safe integer, as a bigint, for exact whole-microdollar conversion. */
const MAX_SAFE_MICROS = BigInt(Number.MAX_SAFE_INTEGER)

/** One USD figure as exact whole microdollars, or undefined when it does not convert exactly. */
function usdMicrosOf(value: unknown): number | undefined {
  let text: string
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return undefined
    text = String(value)
  } else if (typeof value === "string") {
    text = value.trim()
  } else {
    return undefined
  }
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/u.exec(text)
  if (match === null) return undefined
  const whole = match[1] ?? ""
  const fraction = match[2] ?? ""
  if (fraction.length > 6 && /[1-9]/u.test(fraction.slice(6))) return undefined
  const micros = BigInt(whole) * 1_000_000n + BigInt(`${fraction}000000`.slice(0, 6))
  if (micros > MAX_SAFE_MICROS) return undefined
  return Number(micros)
}

/** The numeric, provider-enforceable bound on one call's billable request. One action is always one vendor call. */
export interface SpendBound {
  readonly calls: 1
  readonly unit: BoundUnit
  readonly max: number
  readonly detail: string
}

/** Where one action sends its request. */
interface PlanTarget {
  readonly account: string
  readonly server: string
  readonly endpoint: string
  readonly tool: string
  readonly model: string
  readonly routing: string
}

/** The preview's price status: no provider call is made, so no USD price is resolved or estimated yet. */
const PRICE_DISCLOSURE = {
  status: "unresolved",
  currency: "USD",
  source: "OpenRouter list-model-endpoints, a free read; the commit does not read it",
  detail:
    "The preview makes no provider call and states no USD price or zero placeholder. The commit runs the confirmed vendor tool once after the forced question and reports provider-reported usage when present; no local host USD ceiling is configured.",
} as const

/** The public disclosure every preview answers beside its action output. */
export interface Disclosure {
  readonly target: PlanTarget
  readonly request: Record<string, unknown>
  readonly private_payload: readonly string[]
  readonly routing: string
  readonly spend_bound: SpendBound
  readonly price: typeof PRICE_DISCLOSURE
  readonly cost_detail: string
}

const DISCLOSURE_PROPERTIES: Readonly<Record<string, JsonSchema>> = {
  target: {
    type: "object",
    title: "Target",
    properties: {
      account: { type: "string", minLength: 1 },
      server: { type: "string", minLength: 1 },
      endpoint: { type: "string", minLength: 1 },
      tool: { type: "string", minLength: 1 },
      model: { type: "string", minLength: 1 },
      routing: { type: "string", minLength: 1 },
    },
    required: ["account", "server", "endpoint", "tool", "model", "routing"],
    additionalProperties: false,
  },
  request: { type: "object", title: "Exact request" },
  private_payload: {
    type: "array",
    title: "Private payload fields",
    items: { type: "string", minLength: 1 },
    uniqueItems: true,
  },
  routing: { type: "string", title: "Routing" },
  spend_bound: {
    type: "object",
    title: "Hard spend bound",
    properties: {
      calls: { type: "integer", const: 1 },
      unit: { type: "string", enum: [...BOUND_UNITS] },
      max: { type: "number", exclusiveMinimum: 0 },
      detail: { type: "string", minLength: 1 },
    },
    required: ["calls", "unit", "max", "detail"],
    additionalProperties: false,
  },
  price: {
    type: "object",
    title: "Price status",
    properties: {
      status: { type: "string", const: "unresolved" },
      currency: { type: "string", const: "USD" },
      source: { type: "string", minLength: 1 },
      detail: { type: "string", minLength: 1 },
    },
    required: ["status", "currency", "source", "detail"],
    additionalProperties: false,
  },
  cost_detail: { type: "string", title: "Cost disclosure", minLength: 1 },
}

/** A commit answer's usage mark: only an exact provider-reported measured cost settles charged work. */
export const USAGE_SCHEMA: JsonSchema = {
  type: "object",
  title: "Usage",
  properties: {
    status: { type: "string", const: "measured" },
    currency: { type: "string", const: "USD" },
    usd_micros: { type: "integer", minimum: 0 },
    source: { type: "string", minLength: 1 },
    detail: { type: "string", minLength: 1 },
  },
  required: ["status", "currency", "usd_micros", "source", "detail"],
  additionalProperties: false,
}

/** A preview's output schema: the action output plus the required disclosure. */
export function previewOutput(base: JsonSchema): JsonSchema {
  const properties = plain(base.properties) ? (base.properties as Readonly<Record<string, JsonSchema>>) : {}
  const required = Array.isArray(base.required) ? [...(base.required as readonly string[])] : []
  return {
    ...base,
    properties: { ...properties, ...DISCLOSURE_PROPERTIES },
    required: [...required, "target", "request", "private_payload", "routing", "spend_bound", "price", "cost_detail"],
    additionalProperties: false,
  }
}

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

/** A preview's public answer, as the register stores it and the commit reads it back. */
export interface PlanAnswer {
  readonly method: string
  readonly output: Record<string, unknown>
  /** The account the plan was made for, which the answer repeats so `act` checks it. */
  readonly account: string
  readonly reaches?: readonly Party[]
  readonly changes: readonly string[]
  readonly cost: PlanCost
  readonly trust: typeof TRUST
}

/** A stored plan's public answer, with its disclosure fields read back for the commit to re-check. */
interface PlannedPlan extends PlanAnswer {
  readonly target: PlanTarget
  readonly request: Record<string, unknown>
  readonly private_payload: readonly string[]
  readonly routing: string
  readonly spend_bound: SpendBound
}

/** A preview's answer for one commit. The request is inside `output`, in the fields a person sees. */
export function planAnswer(
  method: string,
  output: Record<string, unknown>,
  changes: readonly string[],
  cost: string,
  reaches: readonly Party[] = [],
): PlanAnswer {
  const account = typeof output.account === "string" ? output.account : ""
  return {
    method,
    output: { ...output, cost_detail: cost },
    account,
    ...(reaches.length === 0 ? {} : { reaches: reaches.slice(0, REACHES_MAX) }),
    changes: changesOf(...changes),
    cost: planCost(),
    trust: TRUST,
  }
}

/** The target a preview names: the account's MCP server, one vendor tool and the model route. */
function targetOf(account: string, tool: string, model: string, routing: string): PlanTarget {
  return { account, server: serverName(account), endpoint: MCP_URL, tool, model, routing }
}

/** The parties a preview reaches: the hosted endpoint and the provider route it discloses. */
export function reachesOf(account: string, routing: string): readonly Party[] {
  return [
    { id: MCP_URL, label: `OpenRouter hosted MCP server (${account})` },
    { id: "provider:openrouter-routing", label: routing.slice(0, 200) },
  ]
}

/** The public disclosure object for one request. */
export function disclosureOf(
  account: string,
  tool: string,
  model: string,
  request: Record<string, unknown>,
  routing: string,
  privatePayload: readonly string[],
  spendBound: SpendBound,
): Disclosure {
  return {
    target: targetOf(account, tool, model, routing),
    request,
    private_payload: privatePayload.filter((field) => Object.hasOwn(request, field)),
    routing,
    spend_bound: spendBound,
    price: PRICE_DISCLOSURE,
    cost_detail: costLine(spendBound, routing),
  }
}

/** The cost line, naming the hard request bound and the unknown USD price at preview. */
export function costLine(bound: SpendBound, routing: string): string {
  const unit = bound.unit === "requests" && bound.max === 1 ? "request" : bound.unit.replaceAll("_", " ")
  return (
    `Hard request bound: one vendor call, at most ${bound.max} ${unit} (${bound.detail}). ` +
    `Sent to OpenRouter with routing: ${routing}. USD price is unknown at preview and is never assumed or replaced by zero. ` +
    "The commit runs the confirmed OpenRouter tool once and reports provider-reported usage when present. No local host USD ceiling is configured."
  )
}

/** The ordinary change lines: target, payload/routing, bound and the unknown USD price disclosure. */
export function changeLines(target: PlanTarget, disclosure: Disclosure, bound: SpendBound): readonly string[] {
  const payload = disclosure.private_payload.length === 0 ? "the request fields" : disclosure.private_payload.join(", ")
  const unit = bound.unit === "requests" && bound.max === 1 ? "request" : bound.unit.replaceAll("_", " ")
  return [
    `Target: account ${target.account} via ${target.server} (${target.endpoint}), tool ${target.tool}, model ${target.model}; routing: ${target.routing}.`,
    `Sends the exact request in output.request to OpenRouter and its routed provider; private payload fields: ${payload}.`,
    `Hard request bound: one call, at most ${bound.max} ${unit} (${bound.detail}); the commit re-checks the same bound before dispatch.`,
    "USD price is unresolved at preview and no local host USD ceiling exists; the commit runs the confirmed OpenRouter tool once after the forced question and reports provider-reported usage when present.",
  ]
}

/**
 * One commit's request, re-checked from the plan: the preview's own checks run again on the plan's values, and a value
 * they now refuse is a `PLAN_INVALID` rather than an input error. The commit takes only `{ planId }`, so a refusal here
 * is never the caller's input: the plan was edited after the preview, and the person confirmed a different call.
 */
function rechecked(
  check: (input: Readonly<Record<string, unknown>>) => Record<string, unknown>,
  plan: Pick<PlannedPlan, "request">,
  method: string,
): Record<string, unknown> {
  try {
    return check(plan.request)
  } catch (error) {
    if (error instanceof RegisterError && error.refusal.code === "INPUT_INVALID") throw planRefusal(method)
    throw error
  }
}

/** A stable JSON comparison, independent of object key order. */
function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((value, index) => sameValue(value, right[index]))
  }
  if (typeof left !== "object" || left === null || typeof right !== "object" || right === null) return false
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const leftKeys = Object.keys(leftRecord)
  const rightKeys = Object.keys(rightRecord)
  if (leftKeys.length !== rightKeys.length) return false
  return leftKeys.every((key) => Object.hasOwn(rightRecord, key) && sameValue(leftRecord[key], rightRecord[key]))
}

/**
 * Re-check one commit's request and enforce the same bound and disclosure the preview showed. Any changed request,
 * target, payload list, routing or bound is `PLAN_INVALID` before dispatch.
 */
export function enforcePlan(
  check: (input: Readonly<Record<string, unknown>>) => Record<string, unknown>,
  describe: (request: Readonly<Record<string, unknown>>) => Disclosure,
  plan: PlannedPlan,
  method: string,
): Record<string, unknown> {
  const request = rechecked(check, plan, method)
  const expected = describe(request)
  if (
    !sameValue(request, plan.request) ||
    !sameValue(expected.target, plan.target) ||
    !sameValue(expected.private_payload, plan.private_payload) ||
    expected.routing !== plan.routing ||
    !sameValue(expected.spend_bound, plan.spend_bound)
  ) {
    throw planRefusal(method)
  }
  return request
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
      cost: {
        type: "object",
        properties: {
          kind: { type: "string", const: "unknown" },
          unit: { type: "string", minLength: 1, maxLength: 40 },
          limit: { type: "number", minimum: 0 },
          estimate: { type: "number", minimum: 0 },
          note: { type: "string", maxLength: 160 },
        },
        required: ["kind", "unit"],
        additionalProperties: false,
      },
      trust: { type: "string", enum: [TRUST] },
    },
    required: ["method", "output", "account", "changes", "cost", "trust"],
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

/** Read one stored spend bound, or undefined when it is not a complete, measurable bound. */
function spendBoundOf(value: unknown): SpendBound | undefined {
  if (!plain(value)) return undefined
  if (value.calls !== 1) return undefined
  const unit = value.unit
  if (typeof unit !== "string" || !(BOUND_UNITS as readonly string[]).includes(unit)) return undefined
  const max = value.max
  if (typeof max !== "number" || !Number.isFinite(max) || max <= 0) return undefined
  const detail = value.detail
  if (typeof detail !== "string" || detail.trim() === "") return undefined
  return { calls: 1, unit: unit as BoundUnit, max, detail }
}

function targetOfPlan(value: unknown, account: string): PlanTarget | undefined {
  if (!plain(value)) return undefined
  const { server, endpoint, tool, model, routing } = value
  if (value.account !== account) return undefined
  if (
    typeof server !== "string" || server === "" ||
    typeof endpoint !== "string" || endpoint === "" ||
    typeof tool !== "string" || tool === "" ||
    typeof model !== "string" || model === "" ||
    typeof routing !== "string" || routing === ""
  ) {
    return undefined
  }
  return { account, server, endpoint, tool, model, routing }
}

/** Read a stored unknown-price preview cost, or undefined when its shape is not the contract's. */
function costBoundOf(value: unknown): PlanCost | undefined {
  if (!plain(value)) return undefined
  const allowed = new Set(["kind", "unit", "limit", "estimate", "note"])
  if (Object.keys(value).some((key) => !allowed.has(key))) return undefined
  if (value.kind !== "unknown") return undefined
  const unit = value.unit
  if (unit !== "calls" && unit !== "credits") return undefined
  const limit = value.limit
  const estimate = value.estimate
  for (const field of [limit, estimate]) {
    if (field !== undefined && !(typeof field === "number" && Number.isFinite(field) && field >= 0)) return undefined
  }
  const note = value.note
  if (note !== undefined && (typeof note !== "string" || note.length > 160)) return undefined
  return {
    kind: "unknown",
    unit,
    ...(limit === undefined ? {} : { limit: limit as number }),
    ...(estimate === undefined ? {} : { estimate: estimate as number }),
    ...(note === undefined ? {} : { note: note as string }),
  }
}

/**
 * One commit's plan, checked: it names this commit, its public output names the account the commit runs as, and it
 * carries the target, request, payload list, routing and bound the preview put in that output. A direct call cannot
 * forge one, because the register keeps the preview's own answer and never accepts a plan from the caller.
 */
export function plannedPlan(call: Pick<MethodCall, "account" | "plan">, method: string): PlannedPlan {
  const answer = plain(call.plan) ? call.plan : undefined
  if (answer === undefined || answer.method !== method) throw planRefusal(method)
  const output = plain(answer.output) ? answer.output : undefined
  if (output === undefined) throw planRefusal(method)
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
  const target = targetOfPlan(output.target, call.account)
  const request = plain(output.request) ? output.request : undefined
  const routing = typeof output.routing === "string" && output.routing !== "" ? output.routing : undefined
  const privatePayload =
    Array.isArray(output.private_payload) && output.private_payload.every((field) => typeof field === "string" && field !== "")
      ? (output.private_payload as readonly string[])
      : undefined
  const spendBound = spendBoundOf(output.spend_bound)
  const cost = costBoundOf(answer.cost)
  if (target === undefined || request === undefined || routing === undefined || privatePayload === undefined || spendBound === undefined || cost === undefined) {
    throw planRefusal(method)
  }
  const changes = Array.isArray(answer.changes) ? (answer.changes as readonly unknown[]) : []
  const reaches = Array.isArray(answer.reaches) ? (answer.reaches as readonly Party[]) : []
  return {
    method,
    output,
    account: call.account,
    changes: changes.filter((line): line is string => typeof line === "string"),
    cost,
    trust: TRUST,
    target,
    request,
    private_payload: privatePayload,
    routing,
    spend_bound: spendBound,
    ...(reaches.length === 0 ? {} : { reaches }),
  }
}

/**
 * Run one paid vendor tool once. A failure proven before dispatch is reported as such with no charge; a failure when
 * the vendor may already have dispatched is reported as an uncertain paid outcome: the person is told what to check
 * before deciding on any new plan, and the plugin never retries it.
 */
export async function runBilled(
  runtime: Pick<HandlerRuntime, "tools">,
  call: MethodCall,
  tool: string,
  request: Readonly<Record<string, unknown>>,
): Promise<ToolResult> {
  try {
    return await runtime.tools.runPaid(call, tool, request)
  } catch (error) {
    if (error instanceof ToolError && error.dispatch === "none") throw error
    const reason = error instanceof ToolError ? error.what : error instanceof Error ? error.message : String(error)
    const short = reason.length <= 70 ? reason : `${reason.slice(0, 69)}…`
    throw new ToolError(
      "UNAVAILABLE",
      `paid ${tool} for ${call.account}: outcome is uncertain and may have completed${short === "" ? "" : ` (${short})`}`,
      "Do not repeat it automatically. Check the account's status and get-generation, get-batch or get-video to reconcile what ran and what was charged, then decide with the person whether a new plan is needed.",
      "uncertain",
    )
  }
}

/** A commit's measured-usage mark: exact provider-reported USD cost converted to whole microdollars. */
interface ReportedUsage {
  readonly status: "measured"
  readonly currency: "USD"
  readonly usd_micros: number
  readonly source: string
  readonly detail: string
}

/**
 * Read measured cost from a provider-reported total_cost field in the paid answer when it converts exactly to whole
 * microdollars. Absence or an unconvertible value returns undefined so the caller still returns the paid answer and its
 * ids without discarding them.
 */
export function usageOf(answer: ToolResult, tool: string, _account: string): ReportedUsage | undefined {
  const data = answerData(answer)
  const hasCost = data !== undefined && Object.hasOwn(data, "total_cost")
  const raw = hasCost ? data.total_cost : undefined
  const micros = raw === null || raw === undefined ? undefined : usdMicrosOf(raw)
  if (micros === undefined) return undefined
  return {
    status: "measured",
    currency: "USD",
    usd_micros: micros,
    source: `provider answer total_cost for ${tool}`,
    detail: "Provider-reported cost for this call; reconcile with get-generation, get-batch or get-video when available.",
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
