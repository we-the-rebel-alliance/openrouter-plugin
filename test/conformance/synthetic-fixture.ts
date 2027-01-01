/**
 * The test-only programmatic OpenRouter synthetic provider fixture.
 *
 * The fixture is built through the public `syntheticProviderFixture(...)` factory and describes two synthetic aliases,
 * their exact credit and record state, positive inputs for every declared plugin method and all 31 OpenRouter MCP
 * tools, and one independent expected effect for each of the seven action commits and eight mutating raw MCP tools. The
 * adapter validates every call before mutating state, derives effects and results from the actual account, tool,
 * arguments and state, and records one effect only after a real state transition. No network, real MCP server,
 * credential or paid provider call is used.
 *
 * Pinned plugin-contract 0.8.3 exposes the fixture factory but its conformance worker does not yet carry controlled
 * MCP status or wire mock MCP tools into a plugin's `ctx.tool.list()`. The fixture keeps `options` and `mcpStatus`
 * opt-in through `createFixture` controls, so a newer kit can consume the same fixture without changing this pinned
 * dependency. The tests in `test/fixture/synthetic-fixture.test.ts` drive the real registered callbacks and the packed
 * entry directly; they do not claim the pinned generic worker proved them.
 */
import {
  syntheticProviderFixture,
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticEffectInput,
  type SyntheticExpectedEffect,
  type SyntheticMcpCall,
  type SyntheticMcpTool,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { manifest } from "../../src/manifest.ts"
import { serverName } from "../../src/provider/mcp.ts"

/** The two synthetic account aliases, in the order the fixture declares them. */
export const OPENROUTER_FIXTURE_ALIASES = ["work", "personal"] as const
type Alias = (typeof OPENROUTER_FIXTURE_ALIASES)[number]

/** Clearly synthetic credentials used only by the fixture's fake host connection. */
export const OPENROUTER_FIXTURE_CREDENTIALS: Readonly<Record<Alias, string>> = {
  work: "synthetic-openrouter-work",
  personal: "synthetic-openrouter-personal"
}

/** One OpenCode 2.6.7 MCP status shape, matching the newer fixture control contract. */
export type OpenRouterFixtureMcpStatus =
  | { readonly status: "connected" }
  | { readonly status: "pending" }
  | { readonly status: "disabled" }
  | { readonly status: "failed"; readonly error: string }
  | { readonly status: "needs_auth"; readonly error: string }

/** Opt-in controls understood by a newer fixture factory and ignored harmlessly by the pinned one. */
export interface OpenRouterFixtureControls {
  readonly options?: Readonly<Record<string, unknown>>
  readonly mcpStatus?: Readonly<Record<string, OpenRouterFixtureMcpStatus>>
}

/** The pinned spec plus the newer kit's opt-in fixture controls. */
export interface OpenRouterFixtureSpec extends SyntheticProviderFixtureSpec {
  readonly options?: Readonly<Record<string, unknown>>
  readonly mcpStatus?: Readonly<Record<string, OpenRouterFixtureMcpStatus>>
}

/** The public syntheticProviderFixture factory signature. */
export type OpenRouterFixtureFactory = (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture

/** Synthetic catalogue data shared by the read tools and source snapshots. */
const MODELS = [
  {
    id: "synthetic/atlas-1",
    name: "Atlas One",
    input_modalities: ["text", "image"],
    output_modalities: ["text", "image"],
    context_length: 128000,
    pricing: { prompt: "0.000001", completion: "0.000003", image: "0.04" }
  },
  {
    id: "synthetic/echo-mini",
    name: "Echo Mini",
    input_modalities: ["text"],
    output_modalities: ["text"],
    context_length: 32000,
    pricing: { prompt: "0.0000002", completion: "0.0000006" }
  },
  {
    id: "synthetic/tide-speech",
    name: "Tide Speech",
    input_modalities: ["text"],
    output_modalities: ["audio"],
    context_length: 8000,
    pricing: { prompt: "0.0000004", completion: "0.000001", audio: "0.00002" }
  }
]

const MODEL_ENDPOINTS: Readonly<Record<string, readonly Record<string, unknown>[]>> = {
  "synthetic/atlas-1": [
    {
      provider: "harbour-fast",
      quantization: "bf16",
      context_length: 128000,
      pricing: { prompt: "0.0000012", completion: "0.0000036", image: "0.05" },
      latency_ms: 420,
      uptime_percent: 99.9
    },
    {
      provider: "harbour-cheap",
      quantization: "int8",
      context_length: 128000,
      pricing: { prompt: "0.0000008", completion: "0.0000024", image: "0.04" },
      latency_ms: 810,
      uptime_percent: 99.2
    }
  ],
  "synthetic/echo-mini": [
    {
      provider: "harbour-cheap",
      quantization: "int8",
      context_length: 32000,
      pricing: { prompt: "0.0000002", completion: "0.0000006" },
      latency_ms: 260,
      uptime_percent: 99.7
    }
  ],
  "synthetic/tide-speech": [
    {
      provider: "harbour-fast",
      quantization: "bf16",
      context_length: 8000,
      pricing: { prompt: "0.0000004", completion: "0.000001", audio: "0.00002" },
      latency_ms: 300,
      uptime_percent: 99.8
    }
  ]
}

const PROVIDERS = [
  { id: "harbour-fast", name: "Harbour Fast", latency_ms: 420, uptime_percent: 99.9 },
  { id: "harbour-cheap", name: "Harbour Cheap", latency_ms: 810, uptime_percent: 99.2 }
]

const PRESETS = [
  {
    slug: "synthetic-research",
    name: "Synthetic research",
    description: "Balanced research preset for synthetic fixtures."
  },
  {
    slug: "synthetic-build",
    name: "Synthetic build",
    description: "Terse build preset with a low reasoning effort."
  }
]

interface AccountFixtureState {
  total_credits: number
  total_usage: number
  generations: Record<string, unknown>[]
  videos: Record<string, unknown>[]
  batches: Record<string, unknown>[]
  feedback: Record<string, unknown>[]
}

interface FixtureState {
  accounts: Record<Alias, AccountFixtureState>
}

const INITIAL_STATE: FixtureState = {
  accounts: {
    work: {
      total_credits: 20,
      total_usage: 7.5,
      generations: [
        {
          id: "gen-synthetic-seed-work",
          generation_id: "gen-synthetic-seed-work",
          tool: "seed",
          status: "completed",
          model: "synthetic/echo-mini",
          total_cost: "0.001000",
          text: "Synthetic seed generation."
        }
      ],
      videos: [
        {
          job_id: "job-synthetic-seed-work",
          generation_id: "gen-synthetic-seed-video-work",
          tool: "seed",
          status: "completed",
          model: "synthetic/echo-mini",
          total_cost: "0.350000",
          request: { model: "synthetic/echo-mini", duration: 4 }
        }
      ],
      batches: [
        {
          id: "batch_synthetic_seed_work",
          batch_id: "batch_synthetic_seed_work",
          tool: "seed",
          status: "completed",
          endpoint: "/v1/chat/completions",
          model: "synthetic/echo-mini",
          created_at: "2027-01-15T07:00:00.000Z",
          completed_at: "2027-01-15T07:30:00.000Z"
        }
      ],
      feedback: []
    },
    personal: {
      total_credits: 5,
      total_usage: 1.25,
      generations: [
        {
          id: "gen-synthetic-seed-personal",
          generation_id: "gen-synthetic-seed-personal",
          tool: "seed",
          status: "completed",
          model: "synthetic/echo-mini",
          total_cost: "0.001000",
          text: "Synthetic personal seed generation."
        }
      ],
      videos: [
        {
          job_id: "job-synthetic-seed-personal",
          generation_id: "gen-synthetic-seed-video-personal",
          tool: "seed",
          status: "completed",
          model: "synthetic/echo-mini",
          total_cost: "0.350000",
          request: { model: "synthetic/echo-mini", duration: 4 }
        }
      ],
      batches: [
        {
          id: "batch_synthetic_seed_personal",
          batch_id: "batch_synthetic_seed_personal",
          tool: "seed",
          status: "completed",
          endpoint: "/v1/responses",
          model: "synthetic/echo-mini",
          created_at: "2027-01-15T07:00:00.000Z",
          completed_at: "2027-01-15T07:15:00.000Z"
        }
      ],
      feedback: []
    }
  }
}

/** A fresh mutable initial state for one direct adapter or host run. */
export function createOpenRouterFixtureState(): Record<string, unknown> {
  return structuredClone(INITIAL_STATE) as unknown as Record<string, unknown>
}

/** The action plan inputs, without an account because the register adds it. */
const ACTION_PLAN_INPUTS: Readonly<Record<string, Record<string, unknown>>> = {
  plan_image: { model: "synthetic/atlas-1", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9", resolution: "1K" },
  plan_speech: {
    model: "synthetic/tide-speech",
    input: "The build is green.",
    voice: "alloy",
    instructions: "Calm.",
    response_format: "mp3",
    speed: 1
  },
  plan_video: {
    model: "synthetic/atlas-1",
    prompt: "A harbour at dawn.",
    duration: 8,
    aspect_ratio: "16:9",
    generate_audio: true,
    seed: 7
  },
  plan_transcription: {
    model: "synthetic/atlas-1",
    audio_base64: "QUJD",
    format: "wav",
    language: "en",
    timestamps: "segment",
    diarize: true
  },
  plan_message: {
    model: "synthetic/atlas-1",
    message: "Summarise the note.",
    system: "You are terse.",
    reasoning_effort: "low",
    max_tokens: 512
  },
  plan_batch: {
    endpoint: "/v1/chat/completions",
    model: "synthetic/atlas-1",
    requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 128 } }],
    provider_only: ["harbour-cheap"]
  },
  plan_decision: {
    model: "synthetic/atlas-1",
    state: "The build is green.",
    questions: { ship: { type: "noul", instructions: "Should this ship?", criteria: { true: "Green", false: "Not green" } } }
  }
}

/** One positive raw MCP argument object per reviewed OpenRouter tool. */
export const OPENROUTER_RAW_ARGUMENTS: Readonly<Record<string, Record<string, unknown>>> = {
  "get-endpoint-uptime-history": { provider: "harbour-fast", model: "synthetic/atlas-1" },
  "get-model": { model: "synthetic/atlas-1" },
  "get-session-cost": { session_id: "ses-synthetic-fixture-1" },
  "list-app-rankings": { category: "coding", limit: 2 },
  "list-benchmarks": { model: "synthetic/atlas-1" },
  "list-daily-model-rankings": { model: "synthetic/atlas-1", limit: 2 },
  "list-model-endpoints": { model: "synthetic/atlas-1" },
  "list-models": {},
  "list-providers": {},
  "list-task-classifications": {},
  "ping": {},
  "search-docs": { query: "provider routing" },
  "get-batch": { batch_id: "batch_synthetic_seed_work" },
  "get-credits": {},
  "get-current-key": {},
  "get-generation": { id: "gen-synthetic-seed-work" },
  "get-preset": { slug: "synthetic-research" },
  "get-video": { id: "job-synthetic-seed-work" },
  "list-batches": {},
  "list-preset-versions": { slug: "synthetic-research" },
  "list-presets": {},
  "install-ori-harness": {},
  "spawn-ori-eval": {},
  "generate-image": { model: "synthetic/atlas-1", prompt: "A raw synthetic image.", aspect_ratio: "1:1" },
  "generate-speech": { model: "synthetic/tide-speech", input: "Raw synthetic speech.", voice: "raw-voice" },
  "generate-video": { model: "synthetic/atlas-1", prompt: "A raw synthetic video.", duration: 4 },
  "transcribe-audio": { model: "synthetic/atlas-1", audio_base64: "QUJDRA==", format: "wav" },
  "send-batch": {
    endpoint: "/v1/chat/completions",
    model: "synthetic/atlas-1",
    requests: [{ custom_id: "raw_req_1", body: { messages: [{ role: "user", content: "Raw batch." }], max_tokens: 32 } }]
  },
  "send-decision": {
    model: "synthetic/atlas-1",
    state: "Raw synthetic decision state.",
    questions: { raw: { type: "noul", instructions: "Is this raw state synthetic?" } }
  },
  "send-message": { model: "synthetic/atlas-1", message: "Raw synthetic message.", max_tokens: 64 },
  "send-feedback": { generation_id: "gen-synthetic-seed-work", feedback: "Raw synthetic feedback." }
}

const MUTATING_TOOLS = new Set([
  "generate-image",
  "generate-speech",
  "generate-video",
  "transcribe-audio",
  "send-message",
  "send-batch",
  "send-decision",
  "send-feedback"
])

const RAW_TOOL_NAMES = Object.keys(manifest.methods)
  .filter((method) => method.startsWith("mcp:") && method !== "mcp:*")
  .map((method) => method.slice("mcp:".length))

/** Every reviewed MCP tool, with mutating marked truthfully and a positive argument object. */
export const OPENROUTER_MCP_TOOLS: readonly SyntheticMcpTool[] = RAW_TOOL_NAMES.map((name) => ({
  name,
  mutating: MUTATING_TOOLS.has(name),
  arguments: structuredClone(OPENROUTER_RAW_ARGUMENTS[name] ?? {})
}))

/** The positive input table exposed by the public fixture. */
export const OPENROUTER_FIXTURE_INPUTS: Readonly<Record<string, Record<string, unknown>>> = {
  status: {},
  accounts_list: {},
  probe: { source: "credits" },
  credits: { source: "credits" },
  models: { source: "models" },
  providers: { source: "providers" },
  keys: { source: "keys" },
  presets: { source: "presets" },
  batches: { source: "batches" },
  ...structuredClone(ACTION_PLAN_INPUTS),
  ...Object.fromEntries(RAW_TOOL_NAMES.map((name) => [`mcp:${name}`, structuredClone(OPENROUTER_RAW_ARGUMENTS[name] ?? {})]))
}

/** Expected helpers keep the expected table independent of the adapter implementation. */
function initialWork(): AccountFixtureState {
  return structuredClone(INITIAL_STATE.accounts.work)
}

function expectedEffect(
  tool: string,
  target: string,
  change: (work: AccountFixtureState) => void
): SyntheticExpectedEffect {
  const before = initialWork()
  const after = initialWork()
  change(after)
  return {
    operation: `openrouter.${tool}`,
    account: "work",
    target,
    state: { path: ["accounts", "work"], before, after }
  }
}

/** The exact expected effect of each action commit and each mutating raw MCP tool on the work alias. */
const EXPECTED_EFFECTS: Readonly<Record<string, SyntheticExpectedEffect>> = {
  commit_image: expectedEffect("generate-image", "gen-synthetic-image-1", (work) => {
    work.total_usage = 7.54
    work.generations.push({
      id: "gen-synthetic-image-1",
      generation_id: "gen-synthetic-image-1",
      tool: "generate-image",
      status: "completed",
      model: "synthetic/atlas-1",
      total_cost: "0.040000",
      request: structuredClone(ACTION_PLAN_INPUTS["plan_image"])
    })
  }),
  "mcp:generate-image": expectedEffect("generate-image", "gen-synthetic-image-1", (work) => {
    work.total_usage = 7.54
    work.generations.push({
      id: "gen-synthetic-image-1",
      generation_id: "gen-synthetic-image-1",
      tool: "generate-image",
      status: "completed",
      model: "synthetic/atlas-1",
      total_cost: "0.040000",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["generate-image"])
    })
  }),
  commit_speech: expectedEffect("generate-speech", "gen-synthetic-speech-1", (work) => {
    work.total_usage = 7.521
    work.generations.push({
      id: "gen-synthetic-speech-1",
      generation_id: "gen-synthetic-speech-1",
      tool: "generate-speech",
      status: "completed",
      model: "synthetic/tide-speech",
      total_cost: "0.021000",
      request: structuredClone(ACTION_PLAN_INPUTS["plan_speech"])
    })
  }),
  "mcp:generate-speech": expectedEffect("generate-speech", "gen-synthetic-speech-1", (work) => {
    work.total_usage = 7.521
    work.generations.push({
      id: "gen-synthetic-speech-1",
      generation_id: "gen-synthetic-speech-1",
      tool: "generate-speech",
      status: "completed",
      model: "synthetic/tide-speech",
      total_cost: "0.021000",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["generate-speech"])
    })
  }),
  commit_video: expectedEffect("generate-video", "job-synthetic-video-1", (work) => {
    work.total_usage = 7.85
    work.videos.push({
      job_id: "job-synthetic-video-1",
      generation_id: "gen-synthetic-video-1",
      tool: "generate-video",
      status: "pending",
      model: "synthetic/atlas-1",
      total_cost: "0.350000",
      request: structuredClone(ACTION_PLAN_INPUTS["plan_video"])
    })
  }),
  "mcp:generate-video": expectedEffect("generate-video", "job-synthetic-video-1", (work) => {
    work.total_usage = 7.85
    work.videos.push({
      job_id: "job-synthetic-video-1",
      generation_id: "gen-synthetic-video-1",
      tool: "generate-video",
      status: "pending",
      model: "synthetic/atlas-1",
      total_cost: "0.350000",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["generate-video"])
    })
  }),
  commit_transcription: expectedEffect("transcribe-audio", "gen-synthetic-transcription-1", (work) => {
    work.total_usage = 7.506
    work.generations.push({
      id: "gen-synthetic-transcription-1",
      generation_id: "gen-synthetic-transcription-1",
      tool: "transcribe-audio",
      status: "completed",
      model: "synthetic/atlas-1",
      text: "A short synthetic transcript.",
      total_cost: "0.006000",
      request: structuredClone(ACTION_PLAN_INPUTS["plan_transcription"])
    })
  }),
  "mcp:transcribe-audio": expectedEffect("transcribe-audio", "gen-synthetic-transcription-1", (work) => {
    work.total_usage = 7.506
    work.generations.push({
      id: "gen-synthetic-transcription-1",
      generation_id: "gen-synthetic-transcription-1",
      tool: "transcribe-audio",
      status: "completed",
      model: "synthetic/atlas-1",
      text: "A short synthetic transcript.",
      total_cost: "0.006000",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["transcribe-audio"])
    })
  }),
  commit_message: expectedEffect("send-message", "gen-synthetic-message-1", (work) => {
    work.total_usage = 7.50075
    work.generations.push({
      id: "gen-synthetic-message-1",
      generation_id: "gen-synthetic-message-1",
      tool: "send-message",
      status: "completed",
      model: "synthetic/atlas-1",
      text: "Synthetic reply.",
      total_cost: "0.000750",
      request: structuredClone(ACTION_PLAN_INPUTS["plan_message"])
    })
  }),
  "mcp:send-message": expectedEffect("send-message", "gen-synthetic-message-1", (work) => {
    work.total_usage = 7.50075
    work.generations.push({
      id: "gen-synthetic-message-1",
      generation_id: "gen-synthetic-message-1",
      tool: "send-message",
      status: "completed",
      model: "synthetic/atlas-1",
      text: "Synthetic reply.",
      total_cost: "0.000750",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["send-message"])
    })
  }),
  commit_batch: expectedEffect("send-batch", "batch-synthetic-1", (work) => {
    work.total_usage = 7.512
    work.batches.push({
      id: "batch-synthetic-1",
      batch_id: "batch-synthetic-1",
      tool: "send-batch",
      status: "validating",
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      total_cost: "0.012000",
      created_at: "2027-01-15T08:00:00.000Z",
      request: structuredClone(ACTION_PLAN_INPUTS["plan_batch"])
    })
  }),
  "mcp:send-batch": expectedEffect("send-batch", "batch-synthetic-1", (work) => {
    work.total_usage = 7.512
    work.batches.push({
      id: "batch-synthetic-1",
      batch_id: "batch-synthetic-1",
      tool: "send-batch",
      status: "validating",
      endpoint: "/v1/chat/completions",
      model: "synthetic/atlas-1",
      total_cost: "0.012000",
      created_at: "2027-01-15T08:00:00.000Z",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["send-batch"])
    })
  }),
  commit_decision: expectedEffect("send-decision", "gen-synthetic-decision-1", (work) => {
    work.total_usage = 7.509
    work.generations.push({
      id: "gen-synthetic-decision-1",
      generation_id: "gen-synthetic-decision-1",
      tool: "send-decision",
      status: "completed",
      model: "synthetic/atlas-1",
      answers: { ship: true },
      total_cost: "0.009000",
      request: structuredClone(ACTION_PLAN_INPUTS["plan_decision"])
    })
  }),
  "mcp:send-decision": expectedEffect("send-decision", "gen-synthetic-decision-1", (work) => {
    work.total_usage = 7.509
    work.generations.push({
      id: "gen-synthetic-decision-1",
      generation_id: "gen-synthetic-decision-1",
      tool: "send-decision",
      status: "completed",
      model: "synthetic/atlas-1",
      answers: { raw: true },
      total_cost: "0.009000",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["send-decision"])
    })
  }),
  "mcp:send-feedback": expectedEffect("send-feedback", "feedback-synthetic-1", (work) => {
    work.feedback.push({
      id: "feedback-synthetic-1",
      tool: "send-feedback",
      generation_id: "gen-synthetic-seed-work",
      feedback: "Raw synthetic feedback.",
      status: "received",
      request: structuredClone(OPENROUTER_RAW_ARGUMENTS["send-feedback"])
    })
  })
}

// ── Argument validation ────────────────────────────────────────────────

const ASPECT_RATIOS = [
  "1:1", "1:2", "1:3", "1:4", "1:8", "2:1", "2:3", "3:1", "2.35:1", "3:2", "3:4", "4:1", "4:3", "4:5", "5:2",
  "5:4", "5:7", "7:5", "8:1", "9:16", "16:9", "9:19.5", "19.5:9", "9:20", "20:9", "9:21", "21:9", "auto"
] as const
const RESOLUTIONS = ["512", "768", "1K", "1.5K", "2K", "4K"] as const
const VIDEO_RESOLUTIONS = ["360p", "480p", "720p", "768p", "1080p", "1K", "2K", "4K"] as const
const VIDEO_RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9", "9:21"] as const
const AUDIO_FORMATS = ["wav", "mp3", "flac", "m4a", "ogg", "webm", "aac"] as const
const SPEECH_FORMATS = ["mp3", "pcm"] as const
const TIMESTAMPS = ["segment", "word"] as const
const REASONING_EFFORTS = ["max", "xhigh", "high", "medium", "low", "minimal", "none"] as const
const PROVIDER_SORTS = ["price", "throughput", "latency", "exacto"] as const
const BATCH_ENDPOINTS = ["/v1/chat/completions", "/v1/responses", "/v1/messages", "/v1/embeddings", "/v1/audio/speech"] as const
const QUESTION_KINDS = ["noul", "choice", "score", "box"] as const
const BATCH_BODY_OVERRIDES = ["model", "models", "provider", "max_completion_tokens"] as const

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

class SyntheticFixtureRequestError extends Error {
  readonly code = "SYNTHETIC_FIXTURE_INVALID"

  constructor(message: string) {
    super(`SYNTHETIC_FIXTURE_INVALID: ${message}. Next step: call the synthetic fixture with one declared account, server, tool and argument object.`)
    this.name = "SyntheticFixtureRequestError"
  }
}

function reject(message: string): never {
  throw new SyntheticFixtureRequestError(message)
}

function assertJsonValue(value: unknown, where: string, seen = new Set<object>()): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return
  if (typeof value === "number") {
    if (!Number.isFinite(value)) reject(`${where} must be a finite number`)
    return
  }
  if (typeof value !== "object") reject(`${where} must be JSON data`)
  if (seen.has(value)) reject(`${where} must not contain a cycle`)
  seen.add(value)
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) reject(`${where} must be an ordinary array`)
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) reject(`${where} must not contain a sparse array hole`)
      assertJsonValue(value[index], `${where}[${index}]`, seen)
    }
  } else {
    if (!isPlain(value)) reject(`${where} must be an ordinary object`)
    for (const [key, entry] of Object.entries(value)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") reject(`${where} must not contain ${key}`)
      assertJsonValue(entry, `${where}.${key}`, seen)
    }
  }
  seen.delete(value)
}

function cloneArguments(tool: string, value: unknown): Record<string, unknown> {
  if (!isPlain(value)) reject(`${tool} arguments must be an object`)
  assertJsonValue(value, `${tool} arguments`)
  return structuredClone(value)
}

type FieldCheck = (value: unknown, where: string) => string | undefined

interface FieldRule {
  readonly optional?: boolean
  readonly check: FieldCheck
}

interface ToolRule {
  readonly fields: Readonly<Record<string, FieldRule>>
  readonly check?: (args: Record<string, unknown>) => string | undefined
}

const stringCheck = (options: {
  readonly min?: number
  readonly max?: number
  readonly enumValues?: readonly string[]
} = {}): FieldCheck => (value, where) => {
  if (typeof value !== "string") return `${where} must be a string`
  if (value.trim() === "" && (options.min ?? 0) >= 1) return `${where} must not be empty`
  if (options.min !== undefined && value.length < options.min) return `${where} is shorter than ${options.min} characters`
  if (options.max !== undefined && value.length > options.max) return `${where} is longer than ${options.max} characters`
  if (options.enumValues !== undefined && !options.enumValues.includes(value)) return `${where} is not one of ${options.enumValues.join(", ")}`
  return undefined
}

const integerCheck = (min?: number, max?: number): FieldCheck => (value, where) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return `${where} must be a whole number`
  if (min !== undefined && value < min) return `${where} must be at least ${min}`
  if (max !== undefined && value > max) return `${where} must be at most ${max}`
  return undefined
}

const numberCheck = (): FieldCheck => (value, where) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return `${where} must be a positive finite number`
  return undefined
}

const booleanCheck: FieldCheck = (value, where) => (typeof value === "boolean" ? undefined : `${where} must be a boolean`)

const stringArrayCheck = (maxItems: number): FieldCheck => (value, where) => {
  if (!Array.isArray(value)) return `${where} must be an array of strings`
  if (value.length > maxItems) return `${where} has more than ${maxItems} entries`
  for (const [index, entry] of value.entries()) {
    if (typeof entry !== "string" || entry.trim() === "") return `${where}[${index}] must be a non-empty string`
  }
  return undefined
}

const requiredField = (check: FieldCheck): FieldRule => ({ check })
const optionalField = (check: FieldCheck): FieldRule => ({ optional: true, check })

function providerRoutingCheck(value: unknown, where: string): string | undefined {
  if (!isPlain(value)) return `${where} must be an object`
  const allowed = new Set(["order", "only", "ignore", "allow_fallbacks", "sort"])
  for (const key of Object.keys(value)) if (!allowed.has(key)) return `${where}.${key} is not a declared routing option`
  for (const key of ["order", "only", "ignore"]) {
    if (!(key in value)) continue
    const problem = stringArrayCheck(32)(value[key], `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  if ("allow_fallbacks" in value) {
    const problem = booleanCheck(value["allow_fallbacks"], `${where}.allow_fallbacks`)
    if (problem !== undefined) return problem
  }
  if ("sort" in value) {
    const problem = stringCheck({ enumValues: PROVIDER_SORTS })(value["sort"], `${where}.sort`)
    if (problem !== undefined) return problem
  }
  return undefined
}

function questionsCheck(value: unknown, where: string): string | undefined {
  if (!isPlain(value)) return `${where} must be an object`
  const ids = Object.keys(value)
  if (ids.length === 0) return `${where} must contain at least one question`
  if (ids.length > 20) return `${where} has more than 20 questions`
  for (const id of ids) {
    if (id.trim() === "") return `${where} has an empty question id`
    const question = value[id]
    if (!isPlain(question)) return `${where}.${id} must be an object`
    for (const key of Object.keys(question)) {
      if (key !== "type" && key !== "instructions" && key !== "criteria") return `${where}.${id}.${key} is not a declared question field`
    }
    if (typeof question["type"] !== "string" || !QUESTION_KINDS.includes(question["type"] as (typeof QUESTION_KINDS)[number])) {
      return `${where}.${id}.type must be one of ${QUESTION_KINDS.join(", ")}`
    }
    const instructions = stringCheck({ min: 1 })(question["instructions"], `${where}.${id}.instructions`)
    if (instructions !== undefined) return instructions
    const kind = question["type"] as (typeof QUESTION_KINDS)[number]
    const criteria = question["criteria"]
    if (kind === "box") {
      if (criteria !== undefined) return `${where}.${id} box question must not carry criteria`
      continue
    }
    if (criteria === undefined) {
      if (kind === "noul") continue
      return `${where}.${id} ${kind} question needs criteria`
    }
    if (kind === "noul") {
      if (!isPlain(criteria)) return `${where}.${id}.criteria must be an object with true and false`
      if (Object.keys(criteria).some((key) => key !== "true" && key !== "false")) return `${where}.${id}.criteria has an undeclared field`
      for (const key of ["true", "false"]) {
        const problem = stringCheck({ min: 1 })(criteria[key], `${where}.${id}.criteria.${key}`)
        if (problem !== undefined) return problem
      }
    } else if (kind === "score") {
      if (!Array.isArray(criteria) || criteria.length === 0) return `${where}.${id}.criteria must be a non-empty score rubric`
      if (criteria.length > 20) return `${where}.${id}.criteria has more than 20 levels`
      for (const [index, entry] of criteria.entries()) {
        const problem = stringCheck({ min: 1 })(entry, `${where}.${id}.criteria[${index}]`)
        if (problem !== undefined) return problem
      }
    } else {
      if (!isPlain(criteria)) return `${where}.${id}.criteria must be an object of choice options`
      if (Object.keys(criteria).length === 0) return `${where}.${id}.criteria must contain at least one choice`
      for (const [key, description] of Object.entries(criteria)) {
        if (key.trim() === "") return `${where}.${id}.criteria has an empty option key`
        if (description === null) continue
        const problem = stringCheck({ min: 1 })(description, `${where}.${id}.criteria.${key}`)
        if (problem !== undefined) return problem
      }
    }
  }
  return undefined
}

function stateCheck(value: unknown, where: string): string | undefined {
  if (typeof value === "string") return value.trim() === "" ? `${where} must not be empty` : undefined
  if (Array.isArray(value)) return value.length === 0 ? `${where} must not be empty` : undefined
  if (isPlain(value)) return undefined
  return `${where} must be a string, object or array`
}

function batchRequestsCheck(endpoint: string, value: unknown, where: string): string | undefined {
  if (!Array.isArray(value) || value.length === 0) return `${where} must be a non-empty array`
  if (value.length > 1000) return `${where} has more than 1000 requests`
  const seen = new Set<string>()
  for (const [index, entry] of value.entries()) {
    if (!isPlain(entry)) return `${where}[${index}] must be an object`
    for (const key of Object.keys(entry)) {
      if (key !== "custom_id" && key !== "body") return `${where}[${index}].${key} is not a declared request field`
    }
    const id = stringCheck({ min: 1, max: 200 })(entry["custom_id"], `${where}[${index}].custom_id`)
    if (id !== undefined) return id
    const customID = String(entry["custom_id"])
    if (seen.has(customID)) return `${where} repeats custom_id ${customID}`
    seen.add(customID)
    const body = entry["body"]
    if (!isPlain(body)) return `${where}[${index}].body must be an object`
    for (const key of BATCH_BODY_OVERRIDES) {
      if (Object.hasOwn(body, key)) return `${where}[${index}].body must not carry ${key}`
    }
    if (endpoint === "/v1/responses" && Object.hasOwn(body, "max_tokens")) {
      return `${where}[${index}].body must use max_output_tokens for /v1/responses`
    }
  }
  return undefined
}

const TOOL_RULES: Readonly<Record<string, ToolRule>> = {
  "list-models": { fields: {} },
  "list-providers": { fields: {} },
  "list-presets": { fields: {} },
  "list-batches": { fields: {} },
  "get-credits": { fields: {} },
  "get-current-key": { fields: {} },
  ping: { fields: {} },
  "list-task-classifications": { fields: {} },
  "install-ori-harness": { fields: {} },
  "spawn-ori-eval": { fields: {} },
  "get-model": {
    fields: { model: optionalField(stringCheck({ min: 1 })), id: optionalField(stringCheck({ min: 1 })) },
    check: (args) => (Object.hasOwn(args, "model") !== Object.hasOwn(args, "id") ? undefined : "get-model takes exactly one of model or id")
  },
  "list-model-endpoints": { fields: { model: requiredField(stringCheck({ min: 1 })) } },
  "get-endpoint-uptime-history": {
    fields: { provider: optionalField(stringCheck({ min: 1 })), model: optionalField(stringCheck({ min: 1 })) },
    check: (args) => (Object.hasOwn(args, "provider") || Object.hasOwn(args, "model") ? undefined : "get-endpoint-uptime-history needs provider or model")
  },
  "get-session-cost": { fields: { session_id: requiredField(stringCheck({ min: 1 })) } },
  "list-app-rankings": {
    fields: { category: optionalField(stringCheck({ min: 1 })), limit: optionalField(integerCheck(1, 100)) }
  },
  "list-benchmarks": {
    fields: { model: optionalField(stringCheck({ min: 1 })), category: optionalField(stringCheck({ min: 1 })) }
  },
  "list-daily-model-rankings": {
    fields: { model: optionalField(stringCheck({ min: 1 })), limit: optionalField(integerCheck(1, 100)) }
  },
  "search-docs": { fields: { query: requiredField(stringCheck({ min: 1 })) } },
  "get-batch": {
    fields: { batch_id: optionalField(stringCheck({ min: 1 })), id: optionalField(stringCheck({ min: 1 })) },
    check: (args) => (Object.hasOwn(args, "batch_id") !== Object.hasOwn(args, "id") ? undefined : "get-batch takes exactly one of batch_id or id")
  },
  "get-generation": { fields: { id: requiredField(stringCheck({ min: 1 })) } },
  "get-preset": {
    fields: { slug: optionalField(stringCheck({ min: 1 })), id: optionalField(stringCheck({ min: 1 })) },
    check: (args) => (Object.hasOwn(args, "slug") !== Object.hasOwn(args, "id") ? undefined : "get-preset takes exactly one of slug or id")
  },
  "get-video": {
    fields: { id: optionalField(stringCheck({ min: 1 })), job_id: optionalField(stringCheck({ min: 1 })) },
    check: (args) => (Object.hasOwn(args, "id") !== Object.hasOwn(args, "job_id") ? undefined : "get-video takes exactly one of id or job_id")
  },
  "list-preset-versions": {
    fields: { slug: optionalField(stringCheck({ min: 1 })), preset: optionalField(stringCheck({ min: 1 })) },
    check: (args) => (Object.hasOwn(args, "slug") !== Object.hasOwn(args, "preset") ? undefined : "list-preset-versions takes exactly one of slug or preset")
  },
  "generate-image": {
    fields: {
      model: requiredField(stringCheck({ min: 1, max: 200 })),
      prompt: requiredField(stringCheck({ min: 1, max: 8000 })),
      aspect_ratio: optionalField(stringCheck({ enumValues: ASPECT_RATIOS })),
      resolution: optionalField(stringCheck({ enumValues: RESOLUTIONS })),
      reference_image_urls: optionalField(stringArrayCheck(16))
    }
  },
  "generate-speech": {
    fields: {
      model: requiredField(stringCheck({ min: 1, max: 200 })),
      input: requiredField(stringCheck({ min: 1, max: 4000 })),
      voice: optionalField(stringCheck({ max: 200 })),
      instructions: optionalField(stringCheck({ max: 1000 })),
      response_format: optionalField(stringCheck({ enumValues: SPEECH_FORMATS })),
      speed: optionalField(numberCheck())
    }
  },
  "generate-video": {
    fields: {
      model: requiredField(stringCheck({ min: 1, max: 200 })),
      prompt: optionalField(stringCheck({ max: 8000 })),
      duration: requiredField(integerCheck(1)),
      resolution: optionalField(stringCheck({ enumValues: VIDEO_RESOLUTIONS })),
      aspect_ratio: optionalField(stringCheck({ enumValues: VIDEO_RATIOS })),
      size: optionalField(stringCheck({ min: 1, max: 32 })),
      first_frame_image_url: optionalField(stringCheck({ max: 2048 })),
      last_frame_image_url: optionalField(stringCheck({ max: 2048 })),
      reference_image_urls: optionalField(stringArrayCheck(16)),
      generate_audio: optionalField(booleanCheck),
      seed: optionalField(integerCheck())
    },
    check: (args) => (Object.hasOwn(args, "resolution") && Object.hasOwn(args, "size") ? "generate-video cannot set both resolution and size" : undefined)
  },
  "transcribe-audio": {
    fields: {
      model: requiredField(stringCheck({ min: 1, max: 200 })),
      audio_url: optionalField(stringCheck({ min: 1, max: 2048 })),
      audio_base64: optionalField(stringCheck({ min: 4, max: 44000 })),
      format: optionalField(stringCheck({ enumValues: AUDIO_FORMATS })),
      language: optionalField(stringCheck({ max: 16 })),
      timestamps: optionalField(stringCheck({ enumValues: TIMESTAMPS })),
      diarize: optionalField(booleanCheck)
    },
    check: (args) => {
      const url = Object.hasOwn(args, "audio_url")
      const base64 = Object.hasOwn(args, "audio_base64")
      if (url === base64) return "transcribe-audio takes exactly one of audio_url or audio_base64"
      if (base64 && !Object.hasOwn(args, "format")) return "transcribe-audio with audio_base64 needs format"
      return undefined
    }
  },
  "send-message": {
    fields: {
      model: requiredField(stringCheck({ min: 1, max: 200 })),
      message: requiredField(stringCheck({ min: 1, max: 32000 })),
      system: optionalField(stringCheck({ max: 16000 })),
      provider: optionalField(providerRoutingCheck),
      reasoning_effort: optionalField(stringCheck({ enumValues: REASONING_EFFORTS })),
      max_tokens: requiredField(integerCheck(1)),
      timeout_ms: optionalField(integerCheck(1))
    }
  },
  "send-batch": {
    fields: {
      endpoint: requiredField(stringCheck({ enumValues: BATCH_ENDPOINTS })),
      model: requiredField(stringCheck({ min: 1, max: 200 })),
      requests: requiredField(() => undefined),
      provider_only: optionalField(stringArrayCheck(32))
    },
    check: (args) => batchRequestsCheck(String(args["endpoint"]), args["requests"], "send-batch.requests")
  },
  "send-decision": {
    fields: {
      model: requiredField(stringCheck({ min: 1, max: 200 })),
      state: requiredField(stateCheck),
      questions: requiredField(questionsCheck),
      provider: optionalField(providerRoutingCheck)
    }
  },
  "send-feedback": {
    fields: {
      generation_id: requiredField(stringCheck({ min: 1, max: 200 })),
      feedback: requiredField(stringCheck({ min: 1, max: 4000 }))
    }
  }
}

function validateToolArguments(tool: string, args: Record<string, unknown>): void {
  const rule = TOOL_RULES[tool]
  if (rule === undefined) reject(`unknown fixture tool ${JSON.stringify(tool)}`)
  const problems: string[] = []
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(rule.fields, key)) problems.push(`${key} is not a declared argument`)
  }
  for (const [key, field] of Object.entries(rule.fields)) {
    if (!Object.hasOwn(args, key)) {
      if (field.optional !== true) problems.push(`missing required ${key}`)
      continue
    }
    const problem = field.check(args[key], `${tool}.${key}`)
    if (problem !== undefined) problems.push(problem)
  }
  const whole = rule.check?.(args)
  if (whole !== undefined) problems.push(whole)
  if (problems.length > 0) reject(`invalid ${tool} fixture request: ${problems.join("; ")}`)
}

// ── State helpers and adapter ──────────────────────────────────────────

const MUTATION_KINDS: Readonly<Record<string, "image" | "speech" | "video" | "transcription" | "message" | "batch" | "decision" | "feedback">> = {
  "generate-image": "image",
  "generate-speech": "speech",
  "generate-video": "video",
  "transcribe-audio": "transcription",
  "send-message": "message",
  "send-batch": "batch",
  "send-decision": "decision",
  "send-feedback": "feedback"
}

const COST_MICROS: Readonly<Record<string, number>> = {
  image: 40000,
  speech: 21000,
  video: 350000,
  transcription: 6000,
  message: 750,
  batch: 12000,
  decision: 9000,
  feedback: 0
}

const COST_TEXT: Readonly<Record<string, string | undefined>> = {
  image: "0.040000",
  speech: "0.021000",
  video: "0.350000",
  transcription: "0.006000",
  message: "0.000750",
  batch: "0.012000",
  decision: "0.009000",
  feedback: undefined
}

const ID_BASES: Readonly<Record<Alias, Readonly<Record<string, string>>>> = {
  work: {
    image: "gen-synthetic-image",
    speech: "gen-synthetic-speech",
    video: "job-synthetic-video",
    transcription: "gen-synthetic-transcription",
    message: "gen-synthetic-message",
    batch: "batch-synthetic",
    decision: "gen-synthetic-decision",
    feedback: "feedback-synthetic"
  },
  personal: {
    image: "gen-synthetic-personal-image",
    speech: "gen-synthetic-personal-speech",
    video: "job-synthetic-personal-video",
    transcription: "gen-synthetic-personal-transcription",
    message: "gen-synthetic-personal-message",
    batch: "batch-synthetic-personal",
    decision: "gen-synthetic-personal-decision",
    feedback: "feedback-synthetic-personal"
  }
}

function accountOf(state: Record<string, unknown>, alias: Alias): AccountFixtureState {
  const accounts = state["accounts"]
  if (!isPlain(accounts)) reject("fixture state has no accounts map")
  const account = accounts[alias]
  if (!isPlain(account)) reject(`fixture state has no account ${alias}`)
  if (
    !Array.isArray(account["generations"]) ||
    !Array.isArray(account["videos"]) ||
    !Array.isArray(account["batches"]) ||
    !Array.isArray(account["feedback"])
  ) {
    reject(`fixture state account ${alias} is incomplete`)
  }
  return account as unknown as AccountFixtureState
}

function recordsFor(account: AccountFixtureState, kind: string): Record<string, unknown>[] {
  if (kind === "video") return account.videos
  if (kind === "batch") return account.batches
  if (kind === "feedback") return account.feedback
  return account.generations
}

function nextIdentifier(account: AccountFixtureState, alias: Alias, tool: string, kind: string): string {
  const count = recordsFor(account, kind).filter((entry) => entry["tool"] === tool).length
  return `${ID_BASES[alias][kind]}-${count + 1}`
}

function addUsage(usage: number, micros: number): number {
  return (Math.round(usage * 1_000_000) + micros) / 1_000_000
}

function generationRead(account: AccountFixtureState, id: string): Record<string, unknown> | undefined {
  for (const record of [...account.generations, ...account.videos]) {
    if (record["id"] === id || record["generation_id"] === id || record["job_id"] === id) return record
  }
  return undefined
}

function keyMetadata(alias: Alias): Record<string, unknown> {
  return {
    label: `synthetic ${alias} key`,
    limit: 100,
    limit_remaining: 50,
    usage: 50,
    limit_reset: "monthly",
    is_free_tier: false,
    hash: "synthetic-hash-should-not-appear"
  }
}

function readTool(tool: string, args: Record<string, unknown>, alias: Alias, state: Record<string, unknown>): Record<string, unknown> {
  const account = accountOf(state, alias)
  switch (tool) {
    case "list-models":
      return { data: structuredClone(MODELS) }
    case "get-model": {
      const id = String(args["model"] ?? args["id"])
      const model = MODELS.find((entry) => entry.id === id)
      return { data: model === undefined ? {} : structuredClone(model) }
    }
    case "list-model-endpoints": {
      const model = String(args["model"])
      return { data: structuredClone(MODEL_ENDPOINTS[model] ?? []) }
    }
    case "list-providers":
      return { data: structuredClone(PROVIDERS) }
    case "get-endpoint-uptime-history":
      return {
        data: [
          {
            provider: args["provider"] ?? "harbour-fast",
            model: args["model"] ?? "synthetic/atlas-1",
            window: "24h",
            uptime_percent: 99.5
          }
        ]
      }
    case "get-session-cost":
      return { data: { session_id: args["session_id"], total_cost: "0.012000", currency: "USD" } }
    case "list-app-rankings":
      return { data: [{ app: "synthetic-app", rank: 1, score: 42 }] }
    case "list-benchmarks":
      return { data: [{ model: args["model"] ?? "synthetic/atlas-1", benchmark: "synthetic-bench", score: 88 }] }
    case "list-daily-model-rankings":
      return { data: [{ rank: 1, model: args["model"] ?? "synthetic/atlas-1", tokens: 1000 }] }
    case "list-task-classifications":
      return { data: [{ task: "synthetic-task", classification: "general" }] }
    case "ping":
      return { data: { ok: true, service: "synthetic-openrouter-fixture" } }
    case "search-docs":
      return {
        data: {
          results: [
            {
              title: "Synthetic fixture docs",
              url: "https://docs.example.test/synthetic",
              snippet: `Synthetic docs result for ${String(args["query"])}.`
            }
          ]
        }
      }
    case "get-credits":
      return { data: { total_credits: account.total_credits, total_usage: account.total_usage } }
    case "get-current-key":
      return { data: keyMetadata(alias) }
    case "get-generation":
      return { data: structuredClone(generationRead(account, String(args["id"])) ?? {}) }
    case "get-video": {
      const id = String(args["id"] ?? args["job_id"])
      const record = account.videos.find(
        (entry) => entry["job_id"] === id || entry["generation_id"] === id || entry["id"] === id
      )
      return { data: structuredClone(record ?? {}) }
    }
    case "get-batch": {
      const id = String(args["batch_id"] ?? args["id"])
      const record = account.batches.find((entry) => entry["id"] === id || entry["batch_id"] === id)
      return { data: structuredClone(record ?? {}) }
    }
    case "list-presets":
      return { data: structuredClone(PRESETS) }
    case "get-preset": {
      const id = String(args["slug"] ?? args["id"])
      const preset = PRESETS.find((entry) => entry.slug === id)
      return { data: preset === undefined ? {} : structuredClone(preset) }
    }
    case "list-preset-versions":
      return {
        data: [{ slug: String(args["slug"] ?? args["preset"]), version: 1, created_at: "2027-01-15T08:00:00.000Z" }]
      }
    case "list-batches":
      return { data: structuredClone(account.batches) }
    case "install-ori-harness":
      return {
        data: {
          instructions: "Synthetic fixture instructions only; no installer is run.",
          steps: ["Read the synthetic instructions."]
        }
      }
    case "spawn-ori-eval":
      return {
        data: {
          instructions: "Synthetic fixture evaluation recipe only; nothing is spawned or run.",
          steps: ["Prepare a synthetic evaluation plan manually."]
        }
      }
    default:
      reject(`unknown read fixture tool ${JSON.stringify(tool)}`)
  }
}

interface MutationOutcome {
  readonly target: string
  readonly response: Record<string, unknown>
}

function mutateAccount(
  state: Record<string, unknown>,
  alias: Alias,
  tool: string,
  args: Record<string, unknown>
): MutationOutcome {
  const kind = MUTATION_KINDS[tool]
  if (kind === undefined) reject(`unknown mutating fixture tool ${JSON.stringify(tool)}`)
  const account = accountOf(state, alias)
  const id = nextIdentifier(account, alias, tool, kind)
  const costText = COST_TEXT[kind]
  const micros = COST_MICROS[kind] ?? 0
  const request = structuredClone(args)
  const model = typeof args["model"] === "string" ? args["model"] : "synthetic/atlas-1"

  if (kind === "video") {
    const generationID = id.replace(/^job-/, "gen-")
    const record = {
      job_id: id,
      generation_id: generationID,
      tool,
      status: "pending",
      model,
      total_cost: costText,
      request
    }
    account.videos.push(record)
    account.total_usage = addUsage(account.total_usage, micros)
    return {
      target: id,
      response: { data: { job_id: id, generation_id: generationID, status: "pending", total_cost: costText } }
    }
  }

  if (kind === "batch") {
    const record = {
      id,
      batch_id: id,
      tool,
      status: "validating",
      endpoint: args["endpoint"],
      model,
      total_cost: costText,
      created_at: "2027-01-15T08:00:00.000Z",
      request
    }
    account.batches.push(record)
    account.total_usage = addUsage(account.total_usage, micros)
    return {
      target: id,
      response: { data: { id, batch_id: id, status: "validating", total_cost: costText } }
    }
  }

  if (kind === "feedback") {
    const record = {
      id,
      tool,
      generation_id: args["generation_id"],
      feedback: args["feedback"],
      status: "received",
      request
    }
    account.feedback.push(record)
    return {
      target: id,
      response: { data: { id, generation_id: args["generation_id"], status: "received" } }
    }
  }

  const record: Record<string, unknown> = {
    id,
    generation_id: id,
    tool,
    status: "completed",
    model,
    total_cost: costText,
    request
  }
  if (kind === "transcription") {
    record["text"] = "A short synthetic transcript."
  } else if (kind === "message") {
    record["text"] = "Synthetic reply."
  } else if (kind === "decision") {
    const questions = isPlain(args["questions"]) ? args["questions"] : {}
    record["answers"] = Object.fromEntries(Object.keys(questions).map((question) => [question, true]))
  }
  account.generations.push(record)
  account.total_usage = addUsage(account.total_usage, micros)

  if (kind === "message") {
    return {
      target: id,
      response: { text: "Synthetic reply.", data: { id, generation_id: id, total_cost: costText } }
    }
  }
  if (kind === "transcription") {
    return {
      target: id,
      response: { data: { id, generation_id: id, text: "A short synthetic transcript.", total_cost: costText } }
    }
  }
  if (kind === "decision") {
    return {
      target: id,
      response: { data: { id, generation_id: id, answers: structuredClone(record["answers"]), total_cost: costText } }
    }
  }
  return {
    target: id,
    response: { data: { id, generation_id: id, total_cost: costText } }
  }
}

function aliasOf(value: unknown, where: string): Alias {
  if (typeof value !== "string" || !OPENROUTER_FIXTURE_ALIASES.includes(value as Alias)) {
    reject(`${where} ${JSON.stringify(value)} is not one of ${OPENROUTER_FIXTURE_ALIASES.join(", ")}`)
  }
  return value as Alias
}

/**
 * The actual fixture adapter. It validates the alias, server, tool and complete argument shape before dispatch,
 * preserves the caller's values, mutates only the active alias's state and records exactly one effect for each
 * applied mutation. A refused or malformed call records no effect and leaves every alias unchanged.
 */
export function callOpenRouterMcp(call: SyntheticMcpCall, context: SyntheticProviderContext): unknown {
  const callAccount = call.account === undefined ? undefined : aliasOf(call.account, "fixture account")
  const contextAccount = context.account === undefined ? undefined : aliasOf(context.account, "active fixture account")
  if (callAccount !== undefined && contextAccount !== undefined && callAccount !== contextAccount) {
    reject(`fixture account ${callAccount} does not match active account ${contextAccount}`)
  }
  const alias = callAccount ?? contextAccount
  if (alias === undefined) reject("the fixture call names no account or active account")
  if (typeof call.server !== "string" || call.server !== serverName(alias)) {
    reject(`fixture server ${JSON.stringify(call.server)} does not match account ${alias} (${serverName(alias)})`)
  }
  if (typeof call.tool !== "string" || !Object.hasOwn(TOOL_RULES, call.tool)) {
    reject(`unknown fixture tool ${JSON.stringify(call.tool)}`)
  }
  const args = cloneArguments(call.tool, call.arguments)
  validateToolArguments(call.tool, args)
  const state = isPlain(context.state) ? context.state : reject("fixture state must be an object")
  if (!MUTATION_KINDS[call.tool]) {
    return readTool(call.tool, args, alias, state)
  }
  const outcome = mutateAccount(state, alias, call.tool, args)
  const effect: SyntheticEffectInput = {
    operation: `openrouter.${call.tool}`,
    account: alias,
    target: outcome.target,
    detail: { tool: call.tool, arguments: structuredClone(args) }
  }
  context.recordEffect(effect)
  return outcome.response
}

/** Deterministic fake person answer for conformance permission asks. */
export function openRouterAnswerAsk(ask: SyntheticAsk): SyntheticAskDecision {
  return ask.probe === "refusal" ? "deny" : "approve"
}

/**
 * Build the exact fixture with any public syntheticProviderFixture factory. Passing a newer contract's factory lets a
 * separate runConformance exercise this same fixture without changing the repository's pinned dependency. Optional
 * controls opt into newer fixture options and controlled MCP connection status; the pinned factory ignores them.
 */
export function createFixture(
  factory: OpenRouterFixtureFactory = syntheticProviderFixture,
  controls: OpenRouterFixtureControls = {}
): SyntheticProviderFixture {
  const spec: OpenRouterFixtureSpec = {
    plugin: manifest.plugin.name,
    accounts: [
      {
        alias: "work",
        profile: { credential: { kind: "pasted", value: OPENROUTER_FIXTURE_CREDENTIALS.work } },
        credential: OPENROUTER_FIXTURE_CREDENTIALS.work
      },
      {
        alias: "personal",
        profile: { oauth: { redirectUri: "http://127.0.0.1:53683/callback" } },
        credential: OPENROUTER_FIXTURE_CREDENTIALS.personal
      }
    ],
    state: createOpenRouterFixtureState(),
    inputs: structuredClone(OPENROUTER_FIXTURE_INPUTS),
    expectedEffects: structuredClone(EXPECTED_EFFECTS),
    mcp: {
      tools: structuredClone(OPENROUTER_MCP_TOOLS),
      call: callOpenRouterMcp
    },
    answerAsk: openRouterAnswerAsk,
    ...(controls.options === undefined ? {} : { options: structuredClone(controls.options) }),
    ...(controls.mcpStatus === undefined ? {} : { mcpStatus: structuredClone(controls.mcpStatus) })
  }
  return factory(spec)
}

/** The trusted programmatic fixture, consumable by the public conformance surface. */
export const openRouterSyntheticFixture: SyntheticProviderFixture = createFixture()
