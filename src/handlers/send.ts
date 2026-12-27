/**
 * The three bounded inference spend actions: a chat message, a batch and a decision request.
 *
 * Each is one `plan_*` method and one `commit_*` method over the OpenRouter MCP tool its action declares. The preview
 * checks the person's input with the same functions the commit re-runs on the plan's own values, and answers the exact
 * tool input the commit sends, its target, its private payload fields, its routing and its hard, measurable request
 * bound. The commit resolves its account from the plan, enforces the same request, target and bound, and runs
 * OpenRouter's tool once after the register's forced confirmation.
 *
 * Every vendor parameter keeps its own name and type: `message`, `system`, `provider` with `order`, `only`, `ignore`,
 * `allow_fallbacks` and `sort`, `reasoning_effort`, `max_tokens` and `timeout_ms` for a message; `endpoint`, `model`,
 * canonical `requests` bodies with `custom_id`, and `provider_only` for a batch; `state` and `questions` for a
 * decision. A value outside the vendor's schema is refused before a plan exists. A message requires `max_tokens`; batch
 * accepts `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1/embeddings` and `/v1/audio/speech` and passes
 * through extra body fields such as `temperature`, stating length unknown when no output-token bound is given.
 */
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { COMMIT_INPUT, type MethodCall, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { answerText, stringAt } from "../provider/answer.ts"
import type { ToolResult } from "../provider/tools.ts"
import {
  changeLines,
  commitSchema,
  costLine,
  disclosureOf,
  enforcePlan,
  nudge,
  plannedPlan,
  planAnswer,
  planSchema,
  previewOutput,
  reachesOf,
  runBilled,
  TRUST,
  USAGE_SCHEMA,
  usageOf,
  type Disclosure,
  type PlanAnswer,
  type SpendBound,
} from "./spend.ts"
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
  requiredInteger,
  requiredProse,
} from "./validate.ts"
import type { HandlerRuntime } from "./index.ts"

/** The most characters a message or a system prompt may take. */
const MESSAGE_MAX = 32_000
const SYSTEM_MAX = 16_000

/** A send output: the account, the model, whatever id or text the vendor reported, and no trusted fact. */
const SEND_OUTPUT: JsonSchema = {
  type: "object",
  properties: {
    account: { type: "string", minLength: 1 },
    model: { type: "string", minLength: 1 },
    id: { type: "string", minLength: 1, maxLength: 200 },
    generation_id: { type: "string", minLength: 1, maxLength: 200 },
    job_id: { type: "string", minLength: 1, maxLength: 200 },
    batch_id: { type: "string", minLength: 1, maxLength: 200 },
    status: { type: "string", minLength: 1, maxLength: 100 },
    text: { type: "string" },
    usage: USAGE_SCHEMA,
    trust: { type: "string", enum: [TRUST] },
  },
  required: ["account", "model", "trust"],
  additionalProperties: false,
}

/** The identity fields every send output reads from the vendor's answer, by its own names. */
function reported(model: string, account: string, answer: ToolResult): Record<string, unknown> {
  const id = stringAt(answer, ["id"], 200)
  const generationID = stringAt(answer, ["generation_id"], 200)
  const jobID = stringAt(answer, ["job_id"], 200)
  const batchID = stringAt(answer, ["batch_id"], 200)
  const status = stringAt(answer, ["status"], 100)
  return {
    account,
    model,
    trust: TRUST,
    ...(id === undefined ? {} : { id }),
    ...(generationID === undefined ? {} : { generation_id: generationID }),
    ...(jobID === undefined ? {} : { job_id: jobID }),
    ...(batchID === undefined ? {} : { batch_id: batchID }),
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
    max_tokens: { type: "integer", title: "Max tokens", minimum: 1, description: "Required hard bound on total tokens generated, including reasoning." },
    timeout_ms: { type: "integer", title: "Timeout", minimum: 1, description: "Abort the call after this many milliseconds; the generation may already have been billed." },
  },
  required: ["model", "message", "max_tokens"],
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

function routingOf(provider: unknown): string {
  if (!plain(provider)) return "OpenRouter default routing: any compatible provider, with fallbacks allowed"
  const parts: string[] = []
  if (Array.isArray(provider.order) && provider.order.length > 0) parts.push(`order ${provider.order.join(", ")}`)
  if (Array.isArray(provider.only) && provider.only.length > 0) parts.push(`only ${provider.only.join(", ")}`)
  if (Array.isArray(provider.ignore) && provider.ignore.length > 0) parts.push(`ignore ${provider.ignore.join(", ")}`)
  if (typeof provider.allow_fallbacks === "boolean") parts.push(`allow_fallbacks ${provider.allow_fallbacks}`)
  if (typeof provider.sort === "string") parts.push(`sort ${provider.sort}`)
  if (parts.length === 0) return "OpenRouter default routing: any compatible provider, with fallbacks allowed"
  const fallback =
    provider.allow_fallbacks === false
      ? "fallbacks disabled"
      : Array.isArray(provider.only) && provider.only.length > 0
        ? "only the listed providers are eligible"
        : "fallbacks allowed"
  return `OpenRouter provider routing (${parts.join("; ")}); ${fallback}`
}

function messageRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, MESSAGE_KEYS)
  const model = modelOf(input.model)
  const message = requiredProse(input.message, "message", MESSAGE_MAX)
  const system = optionalProse(input, "system", SYSTEM_MAX)
  const provider = Object.hasOwn(input, "provider") ? providerOf(input.provider) : undefined
  const effort = optionalEnum(input, "reasoning_effort", REASONING_EFFORTS)
  const maxTokens = requiredInteger(input, "max_tokens", 1, Number.MAX_SAFE_INTEGER)
  const timeout = optionalInteger(input, "timeout_ms", 1, Number.MAX_SAFE_INTEGER)
  const request = {
    model,
    message,
    ...(system === undefined ? {} : { system }),
    ...(provider === undefined ? {} : { provider }),
    ...(effort === undefined ? {} : { reasoning_effort: effort }),
    max_tokens: maxTokens,
    ...(timeout === undefined ? {} : { timeout_ms: timeout }),
  }
  checkBudget(request)
  return request
}

function describeMessage(account: string, request: Readonly<Record<string, unknown>>): Disclosure {
  const model = String(request.model)
  const message = String(request.message)
  const system = typeof request.system === "string" ? request.system : ""
  const maxTokens = Number(request.max_tokens)
  const inputChars = message.length + system.length
  const routing = routingOf(request.provider)
  const spend_bound: SpendBound = {
    calls: 1,
    unit: "output_tokens",
    max: maxTokens,
    detail: `one chat call with at most ${maxTokens} output tokens (including reasoning) and ${inputChars} input characters`,
  }
  return disclosureOf(account, "send-message", model, request as Record<string, unknown>, routing, ["message", "system"], spend_bound)
}

function messagePlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = messageRequest(input)
  const disclosure = describeMessage(account, request)
  const model = String(request.model)
  return planAnswer(
    "commit_message",
    { account, model, trust: TRUST, ...disclosure },
    changeLines(disclosure.target, disclosure, disclosure.spend_bound),
    costLine(disclosure.spend_bound, disclosure.routing),
    reachesOf(account, disclosure.routing),
  )
}

// ── openrouter.batch ────────────────────────────────────────────────────

const BATCH_ENDPOINTS = ["/v1/chat/completions", "/v1/responses", "/v1/messages", "/v1/embeddings", "/v1/audio/speech"] as const
type BatchEndpoint = (typeof BATCH_ENDPOINTS)[number]
const BATCH_KEYS = ["endpoint", "model", "requests", "provider_only"] as const
/** The most requests one batch may hold, as the vendor's own schema says. */
const BATCH_MAX = 1_000
/** The most bytes one batch's requests may take, inside the plan's own budget. */
const BATCH_BUDGET = 40_000
/** Keys a batch body never accepts: each could change the approved model, provider or token bound field. */
const BATCH_BODY_OVERRIDES = ["model", "models", "provider", "max_completion_tokens"] as const
const CHAT_ROLES = ["system", "user", "assistant"] as const
const MESSAGES_ROLES = ["user", "assistant"] as const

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
          body: {
            type: "object",
            title: "Body",
            description: "The request body for the endpoint (additional fields such as temperature are passed through); model, models, provider and max_completion_tokens are refused.",
          },
        },
        required: ["custom_id", "body"],
        additionalProperties: false,
      },
      description: "The requests to run; all share the same endpoint and model. Missing token bounds report length unknown.",
    },
    provider_only: { type: "array", title: "Only these providers", maxItems: 32, items: { type: "string", maxLength: 100 }, description: "Restrict routing to these provider slugs." },
  },
  required: ["endpoint", "model", "requests"],
  additionalProperties: false,
}

/** The body field that bounds output tokens for one token-bounded batch endpoint, or undefined for others. */
function tokenFieldOf(endpoint: string): "max_tokens" | "max_output_tokens" | undefined {
  if (endpoint === "/v1/responses") return "max_output_tokens"
  if (endpoint === "/v1/chat/completions" || endpoint === "/v1/messages") return "max_tokens"
  return undefined
}

/** One canonical message object, checked for its role and bounded text. */
function batchMessageOf(value: unknown, field: string, roles: readonly string[]): { role: string; content: string } {
  if (!plain(value)) throw invalid(`the ${field} is not a message object`, `Pass ${field} as an object with role and content.`)
  onlyKeys(value, ["role", "content"])
  const role = enumOf(value.role, `${field}.role`, roles)
  const content = requiredProse(value.content, `${field}.content`, MESSAGE_MAX)
  return { role, content }
}

/** One canonical message list, checked item by item. */
function batchMessagesOf(value: unknown, field: string, roles: readonly string[]): Array<{ role: string; content: string }> {
  if (!Array.isArray(value) || value.length === 0) throw invalid(`the ${field} is not a list of at least one message`, `Pass ${field} as a list of role and content objects.`)
  if (value.length > BATCH_MAX) throw invalid(`the ${field} holds ${value.length} messages, over ${BATCH_MAX}`, `Pass at most ${BATCH_MAX} messages per request.`)
  return value.map((message, index) => batchMessageOf(message, `${field}[${index}]`, roles))
}

/** The input for a responses request: bounded text or canonical messages. */
function batchResponseInputOf(value: unknown, field: string): string | Array<{ role: string; content: string }> {
  if (typeof value === "string") return requiredProse(value, field, MESSAGE_MAX)
  return batchMessagesOf(value, field, CHAT_ROLES)
}

/**
 * Check one batch request body: refuse model/provider/max_completion_tokens overrides, validate known endpoint fields
 * when present, pass through other parameters such as temperature, and return the output token cap when present.
 */
function batchBodyOf(
  endpoint: BatchEndpoint,
  value: unknown,
  customID: string,
  field: string,
): { readonly body: Record<string, unknown>; readonly tokens: number | undefined } {
  if (!plain(value)) throw invalid(`the request ${customID} carries no body object`, "Pass body as the request body object for the endpoint.")
  const overrides = BATCH_BODY_OVERRIDES.filter((key) => Object.hasOwn(value, key))
  if (overrides.length > 0) {
    throw invalid(
      `the request ${customID} body carries ${overrides.join(", ")}, which can change the approved model, provider or token bound`,
      "Remove those fields; the batch's top-level endpoint and model and the endpoint's own token bound field are the only approved values.",
    )
  }
  const tokenField = tokenFieldOf(endpoint)
  if (tokenField === undefined) {
    return { body: { ...value }, tokens: undefined }
  }
  const body: Record<string, unknown> = { ...value }
  if (endpoint === "/v1/responses") {
    if (Object.hasOwn(body, "max_tokens")) {
      throw invalid(
        `the request ${customID} body uses max_tokens on /v1/responses instead of max_output_tokens`,
        "Use max_output_tokens for /v1/responses batches, or omit it to send with length unknown.",
      )
    }
    if (Object.hasOwn(body, "input")) {
      body.input = batchResponseInputOf(body.input, field)
    }
  } else {
    const roles = endpoint === "/v1/messages" ? MESSAGES_ROLES : CHAT_ROLES
    if (Object.hasOwn(body, "messages")) {
      body.messages = batchMessagesOf(body.messages, field, roles)
    }
    if (endpoint === "/v1/messages" && Object.hasOwn(body, "system")) {
      body.system = requiredProse(body.system, `${field} system`, SYSTEM_MAX)
    }
  }
  if (!Object.hasOwn(body, tokenField)) {
    return { body, tokens: undefined }
  }
  const cap = body[tokenField]
  if (typeof cap !== "number" || !Number.isSafeInteger(cap) || cap < 1) {
    throw invalid(
      `the request ${customID} body has no positive whole ${tokenField}`,
      `Pass a positive whole ${tokenField}, or omit it to send with length unknown.`,
    )
  }
  return { body, tokens: cap }
}

/** Every batch request body, checked for overrides and known fields, with total tokens summed when all provide one. */
function batchRequests(value: unknown, endpoint: BatchEndpoint): { readonly requests: Record<string, unknown>[]; readonly totalTokens: number | undefined } {
  if (!Array.isArray(value) || value.length === 0) throw invalid("the requests are not a list of at least one request", "Pass requests as a list of custom_id and body objects.")
  if (value.length > BATCH_MAX) throw invalid(`the requests hold ${value.length} entries, over ${BATCH_MAX}`, `Pass at most ${BATCH_MAX} requests; a larger batch goes to the vendor's own batches API.`)
  const seen = new Set<string>()
  let totalTokens = 0
  let unknownLength = false
  const requests = value.map((entry, index) => {
    if (!plain(entry)) throw invalid(`the request at ${index} is not an object`, "Pass each request as a custom_id and body object.")
    onlyKeys(entry, ["custom_id", "body"])
    const customID = idOf(entry.custom_id, `requests[${index}].custom_id`, 200)
    if (seen.has(customID)) throw invalid(`two requests use the custom id ${customID}`, "Give every request its own custom_id, so each result maps back.")
    seen.add(customID)
    const checked = batchBodyOf(endpoint, entry.body, customID, `requests[${index}].body`)
    if (checked.tokens === undefined) {
      unknownLength = true
    } else {
      totalTokens += checked.tokens
      if (!Number.isSafeInteger(totalTokens)) {
        throw invalid("the batch token bound is too large to measure", "Use smaller or fewer token bounds in this batch.")
      }
    }
    return { custom_id: customID, body: checked.body }
  })
  return { requests, totalTokens: unknownLength ? undefined : totalTokens }
}

function batchRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, BATCH_KEYS)
  const endpoint = enumOf(input.endpoint, "endpoint", BATCH_ENDPOINTS) as BatchEndpoint
  const model = modelOf(input.model)
  const { requests } = batchRequests(input.requests, endpoint)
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

function describeBatch(account: string, request: Readonly<Record<string, unknown>>): Disclosure {
  const model = String(request.model)
  const endpoint = String(request.endpoint)
  const requests = Array.isArray(request.requests) ? (request.requests as readonly Record<string, unknown>[]) : []
  const field = tokenFieldOf(endpoint)
  let totalTokens = 0
  let unknownLength = field === undefined
  if (field !== undefined) {
    for (const entry of requests) {
      const body = plain(entry.body) ? entry.body : {}
      const cap = body[field]
      if (typeof cap !== "number" || !Number.isSafeInteger(cap) || cap < 1) {
        unknownLength = true
        break
      }
      totalTokens += cap
    }
  }
  const only = Array.isArray(request.provider_only) ? (request.provider_only as readonly string[]) : undefined
  const routing =
    only !== undefined && only.length > 0
      ? `OpenRouter batch routing restricted to providers: ${only.join(", ")}`
      : "OpenRouter default batch routing: any compatible provider for the model, with no provider restriction set"
  const countLabel = `${requests.length} request${requests.length === 1 ? "" : "s"}`
  const spend_bound: SpendBound = unknownLength
    ? {
        calls: 1,
        unit: "requests",
        max: requests.length,
        detail: `one batch submission of ${countLabel} to ${endpoint}; length unknown`,
      }
    : {
        calls: 1,
        unit: "output_tokens",
        max: totalTokens,
        detail: `one batch submission of ${countLabel}, total at most ${totalTokens} output tokens`,
      }
  return disclosureOf(account, "send-batch", model, request as Record<string, unknown>, routing, ["requests"], spend_bound)
}

function batchPlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = batchRequest(input)
  const disclosure = describeBatch(account, request)
  const requests = request.requests as readonly unknown[]
  const model = String(request.model)
  const unknownNote = disclosure.spend_bound.unit === "requests" ? " (length unknown)" : ""
  return planAnswer(
    "commit_batch",
    { account, model, trust: TRUST, ...disclosure },
    [
      ...changeLines(disclosure.target, disclosure, disclosure.spend_bound),
      `Submits ${requests.length} request${requests.length === 1 ? "" : "s"} to ${String(request.endpoint)}${unknownNote}; a batch can take up to 24 hours.`,
    ],
    costLine(disclosure.spend_bound, disclosure.routing),
    reachesOf(account, disclosure.routing),
  )
}

// ── openrouter.decision ─────────────────────────────────────────────────

const QUESTION_KINDS = ["noul", "choice", "score", "box"] as const
const DECISION_KEYS = ["model", "state", "questions", "provider"] as const
/** The most questions one decision request may ask, and the most characters each criterion may take. */
const QUESTIONS_MAX = 20
const CRITERION_MAX = 4_000
/** The most characters one decision state string may take. */
const STATE_MAX = 32_000

const QUESTION_INPUT: JsonSchema = {
  type: "object",
  properties: {
    type: { type: "string", enum: [...QUESTION_KINDS], title: "Kind", description: "The kind of answer: noul, choice, score or box." },
    instructions: { type: "string", title: "Instructions", minLength: 1, maxLength: CRITERION_MAX, description: "What to answer about the state." },
    criteria: { title: "Criteria", description: "The kind's own criteria: a true and false pair, an option map, an ordered rubric, or nothing for a box or a noul." },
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

function describeDecision(account: string, request: Readonly<Record<string, unknown>>): Disclosure {
  const model = String(request.model)
  const state = typeof request.state === "string" ? request.state : JSON.stringify(request.state)
  const questions = plain(request.questions) ? request.questions : {}
  const inputChars = state.length + JSON.stringify(questions).length
  const routing = routingOf(request.provider)
  const spend_bound: SpendBound = {
    calls: 1,
    unit: "input_characters",
    max: inputChars,
    detail: `one decision request with ${inputChars} input characters across state and ${Object.keys(questions).length} question${Object.keys(questions).length === 1 ? "" : "s"}`,
  }
  return disclosureOf(account, "send-decision", model, request as Record<string, unknown>, routing, ["state", "questions"], spend_bound)
}

function decisionPlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = decisionRequest(input)
  const disclosure = describeDecision(account, request)
  const model = String(request.model)
  const asked = Object.keys(request.questions as Record<string, unknown>).length
  return planAnswer(
    "commit_decision",
    { account, model, trust: TRUST, ...disclosure },
    [
      ...changeLines(disclosure.target, disclosure, disclosure.spend_bound),
      `Asks ${asked} question${asked === 1 ? "" : "s"}; the decision request has no output-token field, so paid dispatch also requires the verified provider key spend limit.`,
    ],
    costLine(disclosure.spend_bound, disclosure.routing),
    reachesOf(account, disclosure.routing),
  )
}

// ── The three pairs ─────────────────────────────────────────────────────

/** One pair's shapes: the tool it commits through, the action it is, its input, its request check and its disclosure. */
interface SendPair {
  readonly tool: string
  readonly action: string
  readonly input: JsonSchema
  readonly check: (input: Readonly<Record<string, unknown>>) => Record<string, unknown>
  readonly describe: (account: string, request: Readonly<Record<string, unknown>>) => Disclosure
  readonly plan: (account: string, input: Readonly<Record<string, unknown>>) => PlanAnswer
}

const PAIRS: Readonly<Record<string, SendPair>> = {
  message: { tool: "send-message", action: "openrouter.message", input: MESSAGE_INPUT, check: messageRequest, describe: describeMessage, plan: messagePlan },
  batch: { tool: "send-batch", action: "openrouter.batch", input: BATCH_INPUT, check: batchRequest, describe: describeBatch, plan: batchPlan },
  decision: { tool: "send-decision", action: "openrouter.decision", input: DECISION_INPUT, check: decisionRequest, describe: describeDecision, plan: decisionPlan },
}

/** The output one commit answers: the vendor's own reported fields, and the answer's text where it has one. */
async function commitSend(runtime: HandlerRuntime, call: MethodCall, pair: SendPair, plan: ReturnType<typeof plannedPlan>): Promise<Record<string, unknown>> {
  // The commit re-runs the preview's own checks on the plan's values, and enforces the same target, payload, routing
  // and hard request bound before sending anything.
  const request = enforcePlan(pair.check, (checked) => pair.describe(call.account, checked), plan, plan.method)
  const answer = await runBilled(runtime, call, pair.tool, request)
  const usage = usageOf(answer, pair.tool, call.account)
  const found = reported(String(request.model), call.account, answer)
  const text = answerText(answer)
  await nudge(call, runtime.manifest, pair.action, pair.tool)
  return {
    account: call.account,
    output: { ...found, ...(text === undefined ? {} : { text }), ...(usage === undefined ? {} : { usage }) },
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
        `Preview one ${what[entry.kind] ?? entry.kind} call: the exact request, target, private payload fields, routing, hard request bound and unresolved price status, ` +
        `and the planId ${entry.commit} takes. It calls OpenRouter not at all, and it changes nothing.`,
      input: pair.input,
      output: planSchema(previewOutput(SEND_OUTPUT)),
      async run(input, call) {
        return pair.plan(call.account, input)
      },
    }
    handlers[entry.commit] = {
      description:
        `Commit a ${planMethod}: re-check the request and bound, run OpenRouter's ${pair.tool} once and report measured usage or an uncertain outcome. ` +
        `It takes only the planId ${planMethod} answered.`,
      input: COMMIT_INPUT,
      output: commitSchema(SEND_OUTPUT),
      async run(_input, call) {
        return commitSend(runtime, call, pair, plannedPlan(call, entry.commit))
      },
    }
  }
  return handlers
}
