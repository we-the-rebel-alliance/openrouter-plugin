/**
 * The three inference spend actions: a chat message, a batch and a decision request.
 *
 * Each is one `plan_*` method and one `commit_*` method over the OpenRouter MCP tool its action declares. The preview
 * checks the person's input with the same functions the commit re-runs on the plan's own values, and answers the exact
 * tool input the commit sends. The commit resolves its account from the plan, runs the vendor's tool once, and answers
 * what it reports.
 *
 * Every vendor parameter keeps its own name and type: `message`, `system`, `provider` with `order`, `only`, `ignore`,
 * `allow_fallbacks` and `sort`, `reasoning_effort`, `max_tokens` and `timeout_ms` for a message; `endpoint`, `model`,
 * `requests` with `custom_id` and `body`, and `provider_only` for a batch; `state` and `questions` with the four question
 * kinds for a decision. A value outside the vendor's schema is refused before a plan exists.
 */
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { COMMIT_INPUT, type MethodCall, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { answerText, stringAt } from "../provider/answer.ts"
import type { ToolResult } from "../provider/tools.ts"
import { commitSchema, nudge, plannedPlan, planAnswer, planSchema, rechecked, TRUST, type PlanAnswer } from "./spend.ts"
import {
  bytesOf,
  checkBudget,
  enumOf,
  idOf,
  invalid,
  modelOf,
  onlyKeys,
  optionalBool,
  optionalEnum,
  optionalInteger,
  optionalProse,
  optionalTextList,
  plain,
  requiredProse,
} from "./validate.ts"
import type { HandlerRuntime } from "./index.ts"

/** The most characters a message, a system prompt or a decision state may take. */
const MESSAGE_MAX = 32_000
const SYSTEM_MAX = 16_000
/** The most characters one decision state string may take, and one criterion. */
const STATE_MAX = 32_000

/** A spend cost line for inference, naming what the account's own key reports. */
const costOf = (what: string) =>
  `One ${what} bills this account's OpenRouter credit; the amount depends on the model, the tokens and the provider OpenRouter routes to. The plugin sets no cap.`

/** A send output: the account, the model, whatever id or text the vendor reported, and no trusted fact. */
const SEND_OUTPUT: JsonSchema = {
  type: "object",
  properties: {
    account: { type: "string", minLength: 1 },
    model: { type: "string", minLength: 1 },
    id: { type: "string", minLength: 1, maxLength: 200 },
    generation_id: { type: "string", minLength: 1, maxLength: 200 },
    status: { type: "string", minLength: 1, maxLength: 100 },
    text: { type: "string" },
    trust: { type: "string", enum: [TRUST] },
  },
  required: ["account", "model", "trust"],
  additionalProperties: false,
}

/** The identity fields every send output reads from the vendor's answer, by its own names. */
function reported(model: string, account: string, answer: ToolResult): Record<string, unknown> {
  const id = stringAt(answer, ["id"], 200)
  const generationID = stringAt(answer, ["generation_id"], 200)
  const status = stringAt(answer, ["status"], 100)
  return {
    account,
    model,
    trust: TRUST,
    ...(id === undefined ? {} : { id }),
    ...(generationID === undefined ? {} : { generation_id: generationID }),
    ...(status === undefined ? {} : { status }),
  }
}

// ── openrouter.message ──────────────────────────────────────────────────

const PROVIDER_KEYS = ["order", "only", "ignore", "allow_fallbacks", "sort"] as const
const REASONING_EFFORTS = ["max", "xhigh", "high", "medium", "low", "minimal", "none"] as const
const PROVIDER_SORTS = ["price", "throughput", "latency", "exacto"] as const
const MESSAGE_KEYS = ["model", "message", "system", "provider", "reasoning_effort", "max_tokens", "timeout_ms"] as const

const PROVIDER_INPUT: JsonSchema = {
  type: "object",
  title: "Provider routing",
  properties: {
    order: { type: "array", title: "Order", maxItems: 32, items: { type: "string", maxLength: 100 }, description: "Provider slugs to try first." },
    only: { type: "array", title: "Only", maxItems: 32, items: { type: "string", maxLength: 100 }, description: "Restrict routing to these provider slugs." },
    ignore: { type: "array", title: "Ignore", maxItems: 32, items: { type: "string", maxLength: 100 }, description: "Provider slugs to exclude from routing." },
    allow_fallbacks: { type: "boolean", title: "Allow fallbacks", description: "When false, use only the pinned provider and fail instead of falling back." },
    sort: { type: "string", title: "Sort", enum: [...PROVIDER_SORTS], description: "How to rank candidate providers when order is not set." },
  },
  additionalProperties: false,
}

const MESSAGE_INPUT: JsonSchema = {
  type: "object",
  properties: {
    model: { type: "string", title: "Model", minLength: 1, maxLength: 200, description: "The model slug, from list-models." },
    message: { type: "string", title: "Message", minLength: 1, maxLength: MESSAGE_MAX, description: "The user message to send, exactly as written." },
    system: { type: "string", title: "System prompt", maxLength: SYSTEM_MAX, description: "An optional system prompt, sent as the first message with role system." },
    provider: { ...PROVIDER_INPUT, description: "Provider routing, for an evaluation that needs zero provider variance." },
    reasoning_effort: { type: "string", title: "Reasoning effort", enum: [...REASONING_EFFORTS], description: "How hard a reasoning model should think; omit it for the model's default." },
    max_tokens: { type: "integer", title: "Max tokens", minimum: 1, description: "Cap the total tokens generated, including reasoning." },
    timeout_ms: { type: "integer", title: "Timeout", minimum: 1, description: "Abort the call after this many milliseconds; the generation may already have been billed." },
  },
  required: ["model", "message"],
  additionalProperties: false,
}

/** One provider routing object, checked: the vendor's own keys and value kinds. */
function providerOf(value: unknown): Record<string, unknown> {
  if (!plain(value)) throw invalid("the provider is not an object", "Pass provider as an object of order, only, ignore, allow_fallbacks and sort.")
  onlyKeys(value, PROVIDER_KEYS)
  const order = optionalTextList(value, "order", 32, 100)
  const only = optionalTextList(value, "only", 32, 100)
  const ignore = optionalTextList(value, "ignore", 32, 100)
  const allowFallbacks = optionalBool(value, "allow_fallbacks")
  const sort = optionalEnum(value, "sort", PROVIDER_SORTS)
  return {
    ...(order === undefined ? {} : { order }),
    ...(only === undefined ? {} : { only }),
    ...(ignore === undefined ? {} : { ignore }),
    ...(allowFallbacks === undefined ? {} : { allow_fallbacks: allowFallbacks }),
    ...(sort === undefined ? {} : { sort }),
  }
}

function messageRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, MESSAGE_KEYS)
  const model = modelOf(input.model)
  const message = requiredProse(input.message, "message", MESSAGE_MAX)
  const system = optionalProse(input, "system", SYSTEM_MAX)
  const provider = Object.hasOwn(input, "provider") ? providerOf(input.provider) : undefined
  const effort = optionalEnum(input, "reasoning_effort", REASONING_EFFORTS)
  const maxTokens = optionalInteger(input, "max_tokens", 1, Number.MAX_SAFE_INTEGER)
  const timeout = optionalInteger(input, "timeout_ms", 1, Number.MAX_SAFE_INTEGER)
  const request = {
    model,
    message,
    ...(system === undefined ? {} : { system }),
    ...(provider === undefined ? {} : { provider }),
    ...(effort === undefined ? {} : { reasoning_effort: effort }),
    ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
    ...(timeout === undefined ? {} : { timeout_ms: timeout }),
  }
  checkBudget(request)
  return request
}

function messagePlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = messageRequest(input)
  return planAnswer(
    "commit_message",
    { account, model: request.model, trust: TRUST },
    [
      `Send one ${String(request.message).length}-character message to ${String(request.model)}.`,
      "OpenRouter runs the inference on this account's credit; the amount depends on the tokens and the provider it routes to.",
    ],
    costOf("chat message"),
    request,
  )
}

// ── openrouter.batch ────────────────────────────────────────────────────

const BATCH_ENDPOINTS = ["/v1/chat/completions", "/v1/responses", "/v1/messages", "/v1/embeddings", "/v1/audio/speech"] as const
const BATCH_KEYS = ["endpoint", "model", "requests", "provider_only"] as const
/** The most requests one batch may hold, as the vendor's own schema says. */
const BATCH_MAX = 1_000
/** The most bytes one batch's requests may take, inside the plan's own budget. */
const BATCH_BUDGET = 40_000

const BATCH_INPUT: JsonSchema = {
  type: "object",
  properties: {
    endpoint: { type: "string", title: "Endpoint", enum: [...BATCH_ENDPOINTS], description: "The API shape every request body in this batch targets." },
    model: { type: "string", title: "Model", minLength: 1, maxLength: 200, description: "The model slug every request runs on." },
    requests: {
      type: "array",
      title: "Requests",
      minItems: 1,
      maxItems: BATCH_MAX,
      items: {
        type: "object",
        properties: {
          custom_id: { type: "string", title: "Custom id", minLength: 1, maxLength: 200, description: "An id of your own, echoed back on the matching result." },
          body: { type: "object", title: "Body", description: "The request body exactly as you would POST it to the endpoint, without model." },
        },
        required: ["custom_id", "body"],
        additionalProperties: false,
      },
      description: "The requests to run; all share the same endpoint and model.",
    },
    provider_only: { type: "array", title: "Only these providers", maxItems: 32, items: { type: "string", maxLength: 100 }, description: "Restrict routing to these provider slugs." },
  },
  required: ["endpoint", "model", "requests"],
  additionalProperties: false,
}

/** One batch request body, checked: a JSON object of any shape, as the vendor takes. */
function batchRequests(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0) throw invalid("the requests are not a list of at least one request", "Pass requests as a list of custom_id and body objects.")
  if (value.length > BATCH_MAX) throw invalid(`the requests hold ${value.length} entries, over ${BATCH_MAX}`, `Pass at most ${BATCH_MAX} requests; a larger batch goes to the vendor's own batches API.`)
  const seen = new Set<string>()
  return value.map((entry, index) => {
    if (!plain(entry)) throw invalid(`the request at ${index} is not an object`, "Pass each request as a custom_id and body object.")
    onlyKeys(entry, ["custom_id", "body"])
    const customID = idOf(entry.custom_id, `requests[${index}].custom_id`, 200)
    if (seen.has(customID)) throw invalid(`two requests use the custom id ${customID}`, "Give every request its own custom_id, so each result maps back.")
    seen.add(customID)
    const body = entry.body
    if (!plain(body)) throw invalid(`the request ${customID} carries no body object`, "Pass body as the request body you would POST to the endpoint.")
    return { custom_id: customID, body: { ...body } }
  })
}

function batchRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, BATCH_KEYS)
  const endpoint = enumOf(input.endpoint, "endpoint", BATCH_ENDPOINTS)
  const model = modelOf(input.model)
  const requests = batchRequests(input.requests)
  const only = optionalTextList(input, "provider_only", 32, 100)
  const request = {
    endpoint,
    model,
    requests,
    ...(only === undefined ? {} : { provider_only: only }),
  }
  if (bytesOf(requests) > BATCH_BUDGET) {
    throw invalid(
      `the requests are ${bytesOf(requests)} bytes, over the ${BATCH_BUDGET} bytes one plan holds`,
      "Send fewer requests in one batch, or the vendor's own batches API for a larger one.",
    )
  }
  checkBudget(request)
  return request
}

function batchPlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = batchRequest(input)
  const requests = request.requests as readonly unknown[]
  return planAnswer(
    "commit_batch",
    { account, model: request.model, trust: TRUST },
    [
      `Submit one batch of ${requests.length} requests to ${String(request.endpoint)}, every one on ${String(request.model)}.`,
      "OpenRouter runs the batch on this account's credit; each completed request spends, and a batch can take up to 24 hours.",
    ],
    costOf("batch request"),
    request,
  )
}

// ── openrouter.decision ─────────────────────────────────────────────────

const QUESTION_KINDS = ["noul", "choice", "score", "box"] as const
const DECISION_KEYS = ["model", "state", "questions", "provider"] as const
/** The most questions one decision request may ask, and the most characters each criterion may take. */
const QUESTIONS_MAX = 20
const CRITERION_MAX = 4_000

const QUESTION_INPUT: JsonSchema = {
  type: "object",
  properties: {
    type: { type: "string", enum: [...QUESTION_KINDS], title: "Kind", description: "The kind of answer: noul, choice, score or box." },
    instructions: { type: "string", title: "Instructions", minLength: 1, maxLength: CRITERION_MAX, description: "What to answer about the state." },
    criteria: { description: "The kind's own criteria: a true and false pair, an option map, an ordered rubric, or nothing for a box or a noul." },
  },
  required: ["type", "instructions"],
  additionalProperties: false,
}

const DECISION_INPUT: JsonSchema = {
  type: "object",
  properties: {
    model: { type: "string", title: "Model", minLength: 1, maxLength: 200, description: "The decision model slug; search-docs decisions lists the current ones." },
    state: { title: "State", description: "What to decide about: a string, or a JSON object or array, including image_url parts for a box question." },
    questions: {
      type: "object",
      title: "Questions",
      description: "A map of question id to question.",
      additionalProperties: QUESTION_INPUT,
    },
    provider: { ...PROVIDER_INPUT, description: "Provider routing, with the same shape as a chat completion's provider object." },
  },
  required: ["model", "state", "questions"],
  additionalProperties: false,
}

/** One decision state: a string, an object or an array, as the vendor takes, and never empty. */
function stateOf(value: unknown): string | Record<string, unknown> | readonly unknown[] {
  if (typeof value === "string") {
    if (value.trim() === "") throw invalid("the state is empty", "Pass state as a non-empty string, or a JSON object or array.")
    return requiredProse(value, "state", STATE_MAX)
  }
  if (Array.isArray(value)) {
    if (value.length === 0) throw invalid("the state is an empty list", "Pass state with at least one entry.")
    return value
  }
  if (plain(value)) return { ...value }
  throw invalid("the state is not a string, an object or an array", "Pass state as a string, or a JSON object or array.")
}

/** One question's criteria, checked against its kind. A noul question may omit them, as the vendor's own schema says. */
function criteriaOf(kind: string, value: unknown, id: string): unknown {
  if (kind === "box") {
    if (value !== undefined) throw invalid(`the box question ${id} carries criteria`, "A box question takes instructions only: the image is the state.")
    return undefined
  }
  if (value === undefined) {
    if (kind === "noul") return undefined
    throw invalid(`the ${kind} question ${id} carries no criteria`, `Pass criteria for the ${kind} question ${id}.`)
  }
  if (kind === "noul") {
    if (!plain(value)) throw invalid(`the noul question ${id} has criteria that are not an object`, "Pass criteria as true and false strings.")
    onlyKeys(value, ["true", "false"])
    return {
      true: requiredProse(value.true, `questions.${id}.criteria.true`, CRITERION_MAX),
      false: requiredProse(value.false, `questions.${id}.criteria.false`, CRITERION_MAX),
    }
  }
  if (kind === "score") {
    if (!Array.isArray(value) || value.length === 0) throw invalid(`the score question ${id} has no rubric`, "Pass criteria as an ordered list of levels, lowest first.")
    if (value.length > 20) throw invalid(`the score question ${id} has ${value.length} levels, over 20`, "Keep a rubric to 20 levels or fewer.")
    return value.map((entry, at) => requiredProse(entry, `questions.${id}.criteria[${at}]`, CRITERION_MAX))
  }
  if (!plain(value)) throw invalid(`the choice question ${id} has criteria that are not an object`, "Pass criteria as an option key to description map.")
  const options: Record<string, string | null> = {}
  for (const [key, description] of Object.entries(value)) {
    if (key.trim() === "") throw invalid(`the choice question ${id} has an empty option key`, "Give every option a non-empty key.")
    if (description !== null && typeof description !== "string") {
      throw invalid(`the choice question ${id} option ${key} is not text or null`, "Pass each option as its description, or null for none.")
    }
    if (typeof description === "string" && description.length > CRITERION_MAX) {
      throw invalid(`the choice question ${id} option ${key} is ${description.length} characters, over ${CRITERION_MAX}`, `Keep each option to ${CRITERION_MAX} characters or fewer.`)
    }
    options[key] = description === null ? null : requiredProse(description, `questions.${id}.criteria.${key}`, CRITERION_MAX)
  }
  return options
}

/** The decision questions, checked: each one names a kind and the criteria that kind needs. */
function questionsOf(value: unknown): Record<string, Record<string, unknown>> {
  if (!plain(value)) throw invalid("the questions are not an object", "Pass questions as a map of question id to question.")
  const ids = Object.keys(value)
  if (ids.length === 0) throw invalid("the questions map is empty", "Ask at least one question.")
  if (ids.length > QUESTIONS_MAX) throw invalid(`the questions map holds ${ids.length} questions, over ${QUESTIONS_MAX}`, `Ask at most ${QUESTIONS_MAX} questions.`)
  const questions: Record<string, Record<string, unknown>> = {}
  for (const id of ids) {
    if (id.trim() === "") throw invalid("a question id is empty", "Give every question a non-empty id.")
    const question = value[id]
    if (!plain(question)) throw invalid(`the question ${id} is not an object`, "Pass each question as type, instructions and, where it needs one, criteria.")
    onlyKeys(question, ["type", "instructions", "criteria"])
    const kind = enumOf(question.type, `questions.${id}.type`, QUESTION_KINDS)
    const instructions = requiredProse(question.instructions, `questions.${id}.instructions`, CRITERION_MAX)
    const criteria = criteriaOf(kind, question.criteria, id)
    questions[id] = { type: kind, instructions, ...(criteria === undefined ? {} : { criteria }) }
  }
  return questions
}

function decisionRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, DECISION_KEYS)
  const model = modelOf(input.model)
  const state = stateOf(input.state)
  const questions = questionsOf(input.questions)
  const provider = Object.hasOwn(input, "provider") ? providerOf(input.provider) : undefined
  const request = { model, state, questions, ...(provider === undefined ? {} : { provider }) }
  checkBudget(request)
  return request
}

function decisionPlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = decisionRequest(input)
  const asked = Object.keys(request.questions as Record<string, unknown>).length
  return planAnswer(
    "commit_decision",
    { account, model: request.model, trust: TRUST },
    [
      `Ask ${String(request.model)} one decision request with ${asked} question${asked === 1 ? "" : "s"}.`,
      "OpenRouter runs the decision on this account's credit; the amount depends on the model and the state it reads.",
    ],
    costOf("decision request"),
    request,
  )
}

// ── The three pairs ─────────────────────────────────────────────────────

/** One pair's shapes: the tool it commits through, the action it is, its input, and its request check. */
interface SendPair {
  readonly tool: string
  readonly action: string
  readonly input: JsonSchema
  readonly check: (input: Readonly<Record<string, unknown>>) => Record<string, unknown>
  readonly plan: (account: string, input: Readonly<Record<string, unknown>>) => PlanAnswer
}

const PAIRS: Readonly<Record<string, SendPair>> = {
  message: { tool: "send-message", action: "openrouter.message", input: MESSAGE_INPUT, check: messageRequest, plan: messagePlan },
  batch: { tool: "send-batch", action: "openrouter.batch", input: BATCH_INPUT, check: batchRequest, plan: batchPlan },
  decision: { tool: "send-decision", action: "openrouter.decision", input: DECISION_INPUT, check: decisionRequest, plan: decisionPlan },
}

/** The output one commit answers: the vendor's own reported fields, and the answer's text where it has one. */
async function commitSend(runtime: HandlerRuntime, call: MethodCall, pair: SendPair, plan: PlanAnswer): Promise<Record<string, unknown>> {
  // The commit re-runs the preview's own checks on the plan's values, so a plan edited after the preview is refused.
  const request = rechecked(pair.check, plan, plan.method)
  const answer = await runtime.tools.run(call, pair.tool, request)
  const found = reported(String(request.model), call.account, answer)
  const text = answerText(answer)
  await nudge(call, runtime.manifest, pair.action, pair.tool)
  return {
    account: call.account,
    output: { ...found, ...(text === undefined ? {} : { text }) },
    trust: TRUST,
  }
}

/** Every inference preview and commit, by method, with the shared runtime. */
export function sendHandlers(runtime: HandlerRuntime): Record<string, MethodHandler> {
  const handlers: Record<string, MethodHandler> = {}
  const previews: Readonly<Record<string, { readonly commit: string; readonly kind: string }>> = {
    plan_message: { commit: "commit_message", kind: "message" },
    plan_batch: { commit: "commit_batch", kind: "batch" },
    plan_decision: { commit: "commit_decision", kind: "decision" },
  }
  const what: Readonly<Record<string, string>> = { message: "chat message", batch: "batch", decision: "decision request" }
  for (const [planMethod, entry] of Object.entries(previews)) {
    const pair = PAIRS[entry.kind]
    if (pair === undefined) throw new Error(`the ${planMethod} pair names no vendor tool`)
    handlers[planMethod] = {
      description:
        `Preview one ${what[entry.kind] ?? entry.kind} call: the model and every input it sends, what it costs, and the planId ${entry.commit} takes. ` +
        "It calls OpenRouter not at all, and it changes nothing.",
      input: pair.input,
      output: planSchema(SEND_OUTPUT),
      async run(input, call) {
        return pair.plan(call.account, input)
      },
    }
    handlers[entry.commit] = {
      description: `Commit a ${planMethod}: run OpenRouter's ${pair.tool} once with the input the preview kept, and answer what it reports. It takes only the planId ${planMethod} answered.`,
      input: COMMIT_INPUT,
      output: commitSchema(SEND_OUTPUT),
      async run(_input, call) {
        return commitSend(runtime, call, pair, plannedPlan(call, entry.commit))
      },
    }
  }
  return handlers
}
