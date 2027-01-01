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
import { isDeepStrictEqual } from "node:util"
import { manifest } from "../../src/manifest.ts"
import { serverName } from "../../src/provider/mcp.ts"

/** Deep-freeze one fixture reference so exported data and internal validation cannot be mutated by a caller. */
function deepFreeze<T>(value: T, seen = new WeakSet<object>()): Readonly<T> {
  if (typeof value !== "object" || value === null) return value as Readonly<T>
  if (seen.has(value)) return value as Readonly<T>
  seen.add(value)
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child, seen)
  return Object.freeze(value) as Readonly<T>
}

/** The two synthetic account aliases, in the order the fixture declares them. */
export const OPENROUTER_FIXTURE_ALIASES = deepFreeze(["work", "personal"] as const)
export type OpenRouterFixtureAlias = (typeof OPENROUTER_FIXTURE_ALIASES)[number]
type Alias = OpenRouterFixtureAlias

/** Clearly synthetic credentials used only by the fixture's fake host connection. */
export const OPENROUTER_FIXTURE_CREDENTIALS: Readonly<Record<Alias, string>> = deepFreeze({
  work: "synthetic-openrouter-work",
  personal: "synthetic-openrouter-personal"
})

const FIXTURE_ACCOUNTS = deepFreeze([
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
])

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
const MODELS = deepFreeze([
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
])

const MODEL_ENDPOINTS: Readonly<Record<string, readonly Record<string, unknown>[]>> = deepFreeze({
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
})

const PROVIDERS = deepFreeze([
  { id: "harbour-fast", name: "Harbour Fast", latency_ms: 420, uptime_percent: 99.9 },
  { id: "harbour-cheap", name: "Harbour Cheap", latency_ms: 810, uptime_percent: 99.2 }
])

const PRESETS = deepFreeze([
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
])

const MODEL_IDS = new Set(MODELS.map((model) => model.id))
const PROVIDER_IDS = new Set(PROVIDERS.map((provider) => provider.id))
const PRESET_IDS = new Set(PRESETS.map((preset) => preset.slug))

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

const INITIAL_STATE: FixtureState = deepFreeze({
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
})

/** A fresh mutable initial state for one direct adapter or host run. */
export function createOpenRouterFixtureState(): Record<string, unknown> {
  return structuredClone(INITIAL_STATE) as unknown as Record<string, unknown>
}

/** The action plan inputs, without an account because the register adds it. */
const ACTION_PLAN_INPUTS: Readonly<Record<string, Record<string, unknown>>> = deepFreeze({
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
})

/** One positive raw MCP argument object per reviewed OpenRouter tool, for the work alias. */
export const OPENROUTER_RAW_ARGUMENTS: Readonly<Record<string, Record<string, unknown>>> = deepFreeze({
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
})

const RAW_ARGUMENTS_BY_ALIAS: Readonly<Record<Alias, Readonly<Record<string, Record<string, unknown>>>>> = deepFreeze({
  work: OPENROUTER_RAW_ARGUMENTS,
  personal: {
    ...structuredClone(OPENROUTER_RAW_ARGUMENTS),
    "get-batch": { batch_id: "batch_synthetic_seed_personal" },
    "get-generation": { id: "gen-synthetic-seed-personal" },
    "get-video": { id: "job-synthetic-seed-personal" },
    "send-feedback": { generation_id: "gen-synthetic-seed-personal", feedback: "Raw synthetic feedback." }
  } as Record<string, Record<string, unknown>>
})

/** The exact positive raw argument table owned by one synthetic alias. */
export function openRouterRawArguments(alias: OpenRouterFixtureAlias): Readonly<Record<string, Record<string, unknown>>> {
  const found = RAW_ARGUMENTS_BY_ALIAS[alias]
  if (found === undefined) throw new Error(`unknown fixture alias ${String(alias)}`)
  return found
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
export const OPENROUTER_MCP_TOOLS: readonly SyntheticMcpTool[] = deepFreeze(
  RAW_TOOL_NAMES.map((name) => ({
    name,
    mutating: MUTATING_TOOLS.has(name),
    arguments: structuredClone(OPENROUTER_RAW_ARGUMENTS[name] ?? {})
  }))
)

/** The positive input table exposed by the public fixture. */
export const OPENROUTER_FIXTURE_INPUTS: Readonly<Record<string, Record<string, unknown>>> = deepFreeze({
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
})

/** Expected helpers keep the expected table independent of the adapter implementation. */
function initialAccount(alias: Alias): AccountFixtureState {
  return structuredClone(INITIAL_STATE.accounts[alias]) as AccountFixtureState
}

function expectedEffectFor(
  alias: Alias,
  tool: string,
  target: string,
  change: (account: AccountFixtureState) => void
): SyntheticExpectedEffect {
  const before = initialAccount(alias)
  const after = initialAccount(alias)
  change(after)
  return {
    operation: `openrouter.${tool}`,
    account: alias,
    target,
    state: { path: ["accounts", alias], before, after }
  }
}

function expectedTarget(alias: Alias, work: string, personal: string): string {
  return alias === "work" ? work : personal
}

function expectedUsage(alias: Alias, micros: number): number {
  const base = alias === "work" ? 7.5 : 1.25
  return (Math.round(base * 1_000_000) + micros) / 1_000_000
}

function buildExpectedEffects(alias: Alias): Record<string, SyntheticExpectedEffect> {
  const rawTable = RAW_ARGUMENTS_BY_ALIAS[alias]
  const raw = (tool: string): Record<string, unknown> => {
    const value = rawTable[tool]
    if (value === undefined) throw new Error(`the reference has no raw arguments for ${tool}`)
    return structuredClone(value) as Record<string, unknown>
  }
  const plan = (method: string): Record<string, unknown> => {
    const value = ACTION_PLAN_INPUTS[method]
    if (value === undefined) throw new Error(`the reference has no plan input for ${method}`)
    return structuredClone(value) as Record<string, unknown>
  }
  const imageTarget = expectedTarget(alias, "gen-synthetic-image-1", "gen-synthetic-personal-image-1")
  const speechTarget = expectedTarget(alias, "gen-synthetic-speech-1", "gen-synthetic-personal-speech-1")
  const videoTarget = expectedTarget(alias, "job-synthetic-video-1", "job-synthetic-personal-video-1")
  const videoGeneration = expectedTarget(alias, "gen-synthetic-video-1", "gen-synthetic-personal-video-1")
  const transcriptionTarget = expectedTarget(alias, "gen-synthetic-transcription-1", "gen-synthetic-personal-transcription-1")
  const messageTarget = expectedTarget(alias, "gen-synthetic-message-1", "gen-synthetic-personal-message-1")
  const batchTarget = expectedTarget(alias, "batch-synthetic-1", "batch-synthetic-personal-1")
  const decisionTarget = expectedTarget(alias, "gen-synthetic-decision-1", "gen-synthetic-personal-decision-1")
  const feedbackTarget = expectedTarget(alias, "feedback-synthetic-1", "feedback-synthetic-personal-1")

  return {
    commit_image: expectedEffectFor(alias, "generate-image", imageTarget, (account) => {
      account.total_usage = expectedUsage(alias, 40000)
      account.generations.push({
        id: imageTarget,
        generation_id: imageTarget,
        tool: "generate-image",
        status: "completed",
        model: "synthetic/atlas-1",
        total_cost: "0.040000",
        request: plan("plan_image")
      })
    }),
    "mcp:generate-image": expectedEffectFor(alias, "generate-image", imageTarget, (account) => {
      account.total_usage = expectedUsage(alias, 40000)
      account.generations.push({
        id: imageTarget,
        generation_id: imageTarget,
        tool: "generate-image",
        status: "completed",
        model: "synthetic/atlas-1",
        total_cost: "0.040000",
        request: raw("generate-image")
      })
    }),
    commit_speech: expectedEffectFor(alias, "generate-speech", speechTarget, (account) => {
      account.total_usage = expectedUsage(alias, 21000)
      account.generations.push({
        id: speechTarget,
        generation_id: speechTarget,
        tool: "generate-speech",
        status: "completed",
        model: "synthetic/tide-speech",
        total_cost: "0.021000",
        request: plan("plan_speech")
      })
    }),
    "mcp:generate-speech": expectedEffectFor(alias, "generate-speech", speechTarget, (account) => {
      account.total_usage = expectedUsage(alias, 21000)
      account.generations.push({
        id: speechTarget,
        generation_id: speechTarget,
        tool: "generate-speech",
        status: "completed",
        model: "synthetic/tide-speech",
        total_cost: "0.021000",
        request: raw("generate-speech")
      })
    }),
    commit_video: expectedEffectFor(alias, "generate-video", videoTarget, (account) => {
      account.total_usage = expectedUsage(alias, 350000)
      account.videos.push({
        job_id: videoTarget,
        generation_id: videoGeneration,
        tool: "generate-video",
        status: "pending",
        model: "synthetic/atlas-1",
        total_cost: "0.350000",
        request: plan("plan_video")
      })
    }),
    "mcp:generate-video": expectedEffectFor(alias, "generate-video", videoTarget, (account) => {
      account.total_usage = expectedUsage(alias, 350000)
      account.videos.push({
        job_id: videoTarget,
        generation_id: videoGeneration,
        tool: "generate-video",
        status: "pending",
        model: "synthetic/atlas-1",
        total_cost: "0.350000",
        request: raw("generate-video")
      })
    }),
    commit_transcription: expectedEffectFor(alias, "transcribe-audio", transcriptionTarget, (account) => {
      account.total_usage = expectedUsage(alias, 6000)
      account.generations.push({
        id: transcriptionTarget,
        generation_id: transcriptionTarget,
        tool: "transcribe-audio",
        status: "completed",
        model: "synthetic/atlas-1",
        text: "A short synthetic transcript.",
        total_cost: "0.006000",
        request: plan("plan_transcription")
      })
    }),
    "mcp:transcribe-audio": expectedEffectFor(alias, "transcribe-audio", transcriptionTarget, (account) => {
      account.total_usage = expectedUsage(alias, 6000)
      account.generations.push({
        id: transcriptionTarget,
        generation_id: transcriptionTarget,
        tool: "transcribe-audio",
        status: "completed",
        model: "synthetic/atlas-1",
        text: "A short synthetic transcript.",
        total_cost: "0.006000",
        request: raw("transcribe-audio")
      })
    }),
    commit_message: expectedEffectFor(alias, "send-message", messageTarget, (account) => {
      account.total_usage = expectedUsage(alias, 750)
      account.generations.push({
        id: messageTarget,
        generation_id: messageTarget,
        tool: "send-message",
        status: "completed",
        model: "synthetic/atlas-1",
        text: "Synthetic reply.",
        total_cost: "0.000750",
        request: plan("plan_message")
      })
    }),
    "mcp:send-message": expectedEffectFor(alias, "send-message", messageTarget, (account) => {
      account.total_usage = expectedUsage(alias, 750)
      account.generations.push({
        id: messageTarget,
        generation_id: messageTarget,
        tool: "send-message",
        status: "completed",
        model: "synthetic/atlas-1",
        text: "Synthetic reply.",
        total_cost: "0.000750",
        request: raw("send-message")
      })
    }),
    commit_batch: expectedEffectFor(alias, "send-batch", batchTarget, (account) => {
      account.total_usage = expectedUsage(alias, 12000)
      account.batches.push({
        id: batchTarget,
        batch_id: batchTarget,
        tool: "send-batch",
        status: "validating",
        endpoint: "/v1/chat/completions",
        model: "synthetic/atlas-1",
        total_cost: "0.012000",
        created_at: "2027-01-15T08:00:00.000Z",
        request: plan("plan_batch")
      })
    }),
    "mcp:send-batch": expectedEffectFor(alias, "send-batch", batchTarget, (account) => {
      account.total_usage = expectedUsage(alias, 12000)
      account.batches.push({
        id: batchTarget,
        batch_id: batchTarget,
        tool: "send-batch",
        status: "validating",
        endpoint: "/v1/chat/completions",
        model: "synthetic/atlas-1",
        total_cost: "0.012000",
        created_at: "2027-01-15T08:00:00.000Z",
        request: raw("send-batch")
      })
    }),
    commit_decision: expectedEffectFor(alias, "send-decision", decisionTarget, (account) => {
      account.total_usage = expectedUsage(alias, 9000)
      account.generations.push({
        id: decisionTarget,
        generation_id: decisionTarget,
        tool: "send-decision",
        status: "completed",
        model: "synthetic/atlas-1",
        answers: { ship: true },
        total_cost: "0.009000",
        request: plan("plan_decision")
      })
    }),
    "mcp:send-decision": expectedEffectFor(alias, "send-decision", decisionTarget, (account) => {
      account.total_usage = expectedUsage(alias, 9000)
      account.generations.push({
        id: decisionTarget,
        generation_id: decisionTarget,
        tool: "send-decision",
        status: "completed",
        model: "synthetic/atlas-1",
        answers: { raw: true },
        total_cost: "0.009000",
        request: raw("send-decision")
      })
    }),
    "mcp:send-feedback": expectedEffectFor(alias, "send-feedback", feedbackTarget, (account) => {
      const feedbackRequest = raw("send-feedback")
      account.feedback.push({
        id: feedbackTarget,
        tool: "send-feedback",
        generation_id: feedbackRequest["generation_id"],
        feedback: "Raw synthetic feedback.",
        status: "received",
        request: structuredClone(feedbackRequest)
      })
    })
  }
}

const EXPECTED_EFFECTS_BY_ACCOUNT = deepFreeze({
  work: buildExpectedEffects("work"),
  personal: buildExpectedEffects("personal")
})

/** One account's immutable expected effects for every action commit and mutating raw MCP tool. */
export function openRouterExpectedEffects(alias: OpenRouterFixtureAlias): Readonly<Record<string, SyntheticExpectedEffect>> {
  const found = EXPECTED_EFFECTS_BY_ACCOUNT[alias]
  if (found === undefined) throw new Error(`unknown fixture alias ${String(alias)}`)
  return found
}

/** One immutable expected effect for an account and method key. */
export function openRouterExpectedEffect(alias: OpenRouterFixtureAlias, key: string): SyntheticExpectedEffect {
  const found = openRouterExpectedEffects(alias)[key]
  if (found === undefined) throw new Error(`the fixture has no expected effect ${key} for ${alias}`)
  return found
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

// biome-ignore lint/suspicious/noControlCharactersInRegex: one-line text refuses every control character
const SINGLE_LINE_CONTROL = /[\u0000-\u001f\u007f]/
// biome-ignore lint/suspicious/noControlCharactersInRegex: multiline prose refuses every control character except tab and newline
const PROSE_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

const singleLineCheck = (max: number): FieldCheck => (value, where) => {
  const base = stringCheck({ min: 1, max })(value, where)
  if (base !== undefined) return base
  return SINGLE_LINE_CONTROL.test(value as string) ? `${where} must be one line without control characters` : undefined
}

const proseCheck = (max: number): FieldCheck => (value, where) => {
  const base = stringCheck({ min: 1, max })(value, where)
  if (base !== undefined) return base
  const text = (value as string).replace(/\r\n?/g, "\n")
  return PROSE_CONTROL.test(text) ? `${where} holds a control character` : undefined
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

const stringArrayCheck = (maxItems: number, minItems = 0, eachMax = 100): FieldCheck => (value, where) => {
  if (!Array.isArray(value)) return `${where} must be an array of strings`
  if (value.length < minItems) return `${where} needs at least ${minItems} entries`
  if (value.length > maxItems) return `${where} has more than ${maxItems} entries`
  for (const [index, entry] of value.entries()) {
    const problem = singleLineCheck(eachMax)(entry, `${where}[${index}]`)
    if (problem !== undefined) return problem
  }
  return undefined
}

const urlCheck: FieldCheck = (value, where) => {
  const base = singleLineCheck(2048)(value, where)
  if (base !== undefined) return base
  const text = value as string
  if (/\s/.test(text)) return `${where} must contain no whitespace`
  if (text.startsWith("https://")) {
    let url: URL
    try {
      url = new URL(text)
    } catch {
      return `${where} is not a valid https URL`
    }
    if (url.protocol !== "https:" || url.hostname === "") return `${where} is not a valid https URL`
    if (url.username !== "" || url.password !== "") return `${where} must not contain credentials`
    return undefined
  }
  if (text.startsWith("data:")) {
    const comma = text.indexOf(",")
    if (comma < 5 || text.length <= comma + 1) return `${where} is not a valid data URL`
    const media = text.slice(5, comma)
    const payload = text.slice(comma + 1)
    if (media !== "" && !/^[A-Za-z0-9.+-]+(?:\/[A-Za-z0-9.+-]+)?(?:;[A-Za-z0-9.+-]+=[^;]*)*(?:;base64)?$/.test(media)) {
      return `${where} is not a valid data URL media type`
    }
    if (media.endsWith(";base64")) {
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload) || payload.length === 0) {
        return `${where} data URL has invalid base64 payload`
      }
      const bytes = Buffer.from(payload, "base64")
      if (bytes.length === 0 || bytes.toString("base64") !== payload) return `${where} data URL has non-canonical base64 payload`
    }
    return undefined
  }
  return `${where} must be an https or data URL`
}

const urlArrayCheck = (maxItems: number): FieldCheck => (value, where) => {
  if (!Array.isArray(value)) return `${where} must be an array of URLs`
  if (value.length === 0) return `${where} needs at least 1 URL`
  if (value.length > maxItems) return `${where} has more than ${maxItems} URLs`
  for (const [index, entry] of value.entries()) {
    const problem = urlCheck(entry, `${where}[${index}]`)
    if (problem !== undefined) return problem
  }
  return undefined
}

const base64Check: FieldCheck = (value, where) => {
  const base = stringCheck({ min: 4, max: 44000 })(value, where)
  if (base !== undefined) return base
  const text = value as string
  if (/\s/.test(text) || SINGLE_LINE_CONTROL.test(text)) return `${where} must contain no whitespace or control characters`
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text) || text.length === 0) {
    return `${where} is not valid base64`
  }
  const bytes = Buffer.from(text, "base64")
  if (bytes.length === 0 || bytes.toString("base64") !== text) return `${where} is not canonical base64`
  return undefined
}

const modelCheck: FieldCheck = (value, where) => {
  const base = stringCheck({ min: 1, max: 200 })(value, where)
  if (base !== undefined) return base
  const text = value as string
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(text)) return `${where} is not a model slug`
  if (!MODEL_IDS.has(text)) return `${where} ${JSON.stringify(text)} is not in the synthetic model catalogue`
  return undefined
}

const providerCheck: FieldCheck = (value, where) => {
  const base = singleLineCheck(100)(value, where)
  if (base !== undefined) return base
  if (!PROVIDER_IDS.has(value as string)) return `${where} ${JSON.stringify(value)} is not in the synthetic provider catalogue`
  return undefined
}

const providerListCheck = (maxItems: number): FieldCheck => (value, where) => {
  const base = stringArrayCheck(maxItems, 1)(value, where)
  if (base !== undefined) return base
  for (const [index, entry] of (value as string[]).entries()) {
    if (!PROVIDER_IDS.has(entry)) return `${where}[${index}] ${JSON.stringify(entry)} is not in the synthetic provider catalogue`
  }
  return undefined
}

const presetCheck: FieldCheck = (value, where) => {
  const base = singleLineCheck(200)(value, where)
  if (base !== undefined) return base
  if (!PRESET_IDS.has(value as string)) return `${where} ${JSON.stringify(value)} is not in the synthetic preset catalogue`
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
    const problem = providerListCheck(32)(value[key], `${where}.${key}`)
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
    const instructions = proseCheck(4000)(question["instructions"], `${where}.${id}.instructions`)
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
        const problem = proseCheck(4000)(criteria[key], `${where}.${id}.criteria.${key}`)
        if (problem !== undefined) return problem
      }
    } else if (kind === "score") {
      if (!Array.isArray(criteria) || criteria.length === 0) return `${where}.${id}.criteria must be a non-empty score rubric`
      if (criteria.length > 20) return `${where}.${id}.criteria has more than 20 levels`
      for (const [index, entry] of criteria.entries()) {
        const problem = proseCheck(4000)(entry, `${where}.${id}.criteria[${index}]`)
        if (problem !== undefined) return problem
      }
    } else {
      if (!isPlain(criteria)) return `${where}.${id}.criteria must be an object of choice options`
      if (Object.keys(criteria).length === 0) return `${where}.${id}.criteria must contain at least one choice`
      for (const [key, description] of Object.entries(criteria)) {
        if (key.trim() === "") return `${where}.${id}.criteria has an empty option key`
        if (description === null) continue
        const problem = proseCheck(4000)(description, `${where}.${id}.criteria.${key}`)
        if (problem !== undefined) return problem
      }
    }
  }
  return undefined
}

function stateCheck(value: unknown, where: string): string | undefined {
  if (typeof value === "string") return proseCheck(32000)(value, where)
  if (Array.isArray(value)) {
    if (value.length === 0) return `${where} must not be empty`
    return undefined
  }
  if (isPlain(value)) return undefined
  return `${where} must be a string, object or array`
}

function batchMessageCheck(value: unknown, where: string, roles: readonly string[]): string | undefined {
  if (!isPlain(value)) return `${where} must be a message object`
  for (const key of Object.keys(value)) {
    if (key !== "role" && key !== "content") return `${where}.${key} is not a declared message field`
  }
  if (typeof value["role"] !== "string" || !roles.includes(value["role"])) return `${where}.role must be one of ${roles.join(", ")}`
  return proseCheck(32000)(value["content"], `${where}.content`)
}

function batchMessageListCheck(value: unknown, where: string, roles: readonly string[]): string | undefined {
  if (!Array.isArray(value) || value.length === 0) return `${where} must be a non-empty message list`
  if (value.length > 1000) return `${where} has more than 1000 messages`
  for (const [index, entry] of value.entries()) {
    const problem = batchMessageCheck(entry, `${where}[${index}]`, roles)
    if (problem !== undefined) return problem
  }
  return undefined
}

function boundedNumberCheck(min: number, max: number): FieldCheck {
  return (value, where) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return `${where} must be a finite number`
    if (value < min || value > max) return `${where} must be between ${min} and ${max}`
    return undefined
  }
}

const stopCheck: FieldCheck = (value, where) => {
  if (typeof value === "string") return singleLineCheck(1000)(value, where)
  return stringArrayCheck(4, 1, 1000)(value, where)
}

const logitBiasCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  if (Object.keys(value).length > 100) return `${where} has more than 100 entries`
  for (const [key, entry] of Object.entries(value)) {
    if (!/^-?[0-9]+$/.test(key)) return `${where} token key ${JSON.stringify(key)} is not an integer`
    const problem = boundedNumberCheck(-100, 100)(entry, `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  return undefined
}

const metadataCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  if (Object.keys(value).length > 16) return `${where} has more than 16 entries`
  for (const [key, entry] of Object.entries(value)) {
    if (key.length === 0 || key.length > 64) return `${where} key ${JSON.stringify(key)} must be 1 to 64 characters`
    if (typeof entry !== "string" || entry.length > 512) return `${where}.${key} must be a string of at most 512 characters`
  }
  return undefined
}

function closedFieldProblem(value: Record<string, unknown>, allowed: readonly string[], where: string): string | undefined {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) return `${where}.${key} is not a declared field`
  }
  return undefined
}

const JSON_SCHEMA_TYPES = ["object", "array", "string", "number", "integer", "boolean", "null"] as const
const JSON_SCHEMA_FIELDS = [
  "$schema",
  "$id",
  "title",
  "description",
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const",
  "default",
  "nullable",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "minProperties",
  "maxProperties",
  "pattern",
  "format",
  "uniqueItems",
  "multipleOf",
  "anyOf",
  "oneOf",
  "allOf",
  "not",
  "$defs",
  "definitions"
] as const

function jsonDataProblem(value: unknown, where: string): string | undefined {
  if (value === null || typeof value === "string" || typeof value === "boolean") return undefined
  if (typeof value === "number") return Number.isFinite(value) ? undefined : `${where} must be a finite number`
  if (Array.isArray(value)) {
    if (value.length > 256) return `${where} has more than 256 entries`
    for (const [index, entry] of value.entries()) {
      const problem = jsonDataProblem(entry, `${where}[${index}]`)
      if (problem !== undefined) return problem
    }
    return undefined
  }
  if (isPlain(value)) {
    for (const [key, entry] of Object.entries(value)) {
      const problem = jsonDataProblem(entry, `${where}.${key}`)
      if (problem !== undefined) return problem
    }
    return undefined
  }
  return `${where} must be JSON data`
}

function jsonSchemaListProblem(value: unknown, where: string): string | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 64) return `${where} must be a non-empty array of JSON schemas`
  for (const [index, entry] of value.entries()) {
    const problem = jsonSchemaProblem(entry, `${where}[${index}]`)
    if (problem !== undefined) return problem
  }
  return undefined
}

function jsonSchemaProblem(value: unknown, where: string): string | undefined {
  if (!isPlain(value)) return `${where} must be a JSON schema object`
  if (Object.keys(value).length === 0) return `${where} must be a non-empty JSON schema object`
  const closed = closedFieldProblem(value, JSON_SCHEMA_FIELDS, where)
  if (closed !== undefined) return closed
  if (Object.hasOwn(value, "type")) {
    const type = value["type"]
    if (typeof type === "string") {
      if (!(JSON_SCHEMA_TYPES as readonly string[]).includes(type)) {
        return `${where}.type must be one of ${JSON_SCHEMA_TYPES.join(", ")}`
      }
    } else if (Array.isArray(type)) {
      if (type.length === 0 || type.length > JSON_SCHEMA_TYPES.length) {
        return `${where}.type must list one or more JSON schema types`
      }
      const seen = new Set<string>()
      for (const entry of type) {
        if (typeof entry !== "string" || !(JSON_SCHEMA_TYPES as readonly string[]).includes(entry)) {
          return `${where}.type must list only ${JSON_SCHEMA_TYPES.join(", ")}`
        }
        if (seen.has(entry)) return `${where}.type repeats ${entry}`
        seen.add(entry)
      }
    } else {
      return `${where}.type must be a JSON schema type or list of types`
    }
  }
  for (const key of ["$schema", "$id"] as const) {
    if (!Object.hasOwn(value, key)) continue
    const problem = singleLineCheck(2048)(value[key], `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  for (const key of ["title", "description", "pattern", "format"] as const) {
    if (!Object.hasOwn(value, key)) continue
    const problem = stringCheck({ max: 2048 })(value[key], `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  if (Object.hasOwn(value, "pattern")) {
    try {
      new RegExp(value["pattern"] as string)
    } catch {
      return `${where}.pattern is not a valid regular expression`
    }
  }
  for (const key of ["nullable", "uniqueItems"] as const) {
    if (!Object.hasOwn(value, key)) continue
    const problem = booleanCheck(value[key], `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  for (const key of ["minItems", "maxItems", "minLength", "maxLength", "minProperties", "maxProperties"] as const) {
    if (!Object.hasOwn(value, key)) continue
    const problem = integerCheck(0)(value[key], `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  for (const key of ["minimum", "maximum"] as const) {
    if (!Object.hasOwn(value, key)) continue
    if (typeof value[key] !== "number" || !Number.isFinite(value[key] as number)) {
      return `${where}.${key} must be a finite number`
    }
  }
  if (Object.hasOwn(value, "multipleOf")) {
    const multiple = value["multipleOf"]
    if (typeof multiple !== "number" || !Number.isFinite(multiple) || multiple <= 0) {
      return `${where}.multipleOf must be a positive finite number`
    }
  }
  if (Object.hasOwn(value, "properties")) {
    const properties = value["properties"]
    if (!isPlain(properties)) return `${where}.properties must be an object of JSON schemas`
    for (const [key, entry] of Object.entries(properties)) {
      if (key.trim() === "") return `${where}.properties has an empty property name`
      const problem = jsonSchemaProblem(entry, `${where}.properties.${key}`)
      if (problem !== undefined) return problem
    }
  }
  if (Object.hasOwn(value, "required")) {
    const required = value["required"]
    if (!Array.isArray(required) || required.length === 0 || required.length > 256) {
      return `${where}.required must be a non-empty array of unique property names`
    }
    const seen = new Set<string>()
    for (const [index, entry] of required.entries()) {
      if (typeof entry !== "string" || entry.trim() === "") return `${where}.required[${index}] must be a non-empty string`
      if (seen.has(entry)) return `${where}.required repeats ${JSON.stringify(entry)}`
      seen.add(entry)
    }
  }
  if (Object.hasOwn(value, "additionalProperties")) {
    const additional = value["additionalProperties"]
    if (typeof additional !== "boolean") {
      const problem = jsonSchemaProblem(additional, `${where}.additionalProperties`)
      if (problem !== undefined) return problem
    }
  }
  if (Object.hasOwn(value, "items")) {
    const items = value["items"]
    const problem = Array.isArray(items)
      ? jsonSchemaListProblem(items, `${where}.items`)
      : jsonSchemaProblem(items, `${where}.items`)
    if (problem !== undefined) return problem
  }
  if (Object.hasOwn(value, "enum")) {
    const enumValues = value["enum"]
    if (!Array.isArray(enumValues) || enumValues.length === 0 || enumValues.length > 256) {
      return `${where}.enum must be a non-empty array of JSON values`
    }
    for (const [index, entry] of enumValues.entries()) {
      const problem = jsonDataProblem(entry, `${where}.enum[${index}]`)
      if (problem !== undefined) return problem
    }
  }
  for (const key of ["const", "default"] as const) {
    if (!Object.hasOwn(value, key)) continue
    const problem = jsonDataProblem(value[key], `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  for (const key of ["anyOf", "oneOf", "allOf"] as const) {
    if (!Object.hasOwn(value, key)) continue
    const problem = jsonSchemaListProblem(value[key], `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  if (Object.hasOwn(value, "not")) {
    const problem = jsonSchemaProblem(value["not"], `${where}.not`)
    if (problem !== undefined) return problem
  }
  for (const key of ["$defs", "definitions"] as const) {
    if (!Object.hasOwn(value, key)) continue
    const defs = value[key]
    if (!isPlain(defs)) return `${where}.${key} must be an object of JSON schemas`
    for (const [name, entry] of Object.entries(defs)) {
      if (name.trim() === "") return `${where}.${key} has an empty schema name`
      const problem = jsonSchemaProblem(entry, `${where}.${key}.${name}`)
      if (problem !== undefined) return problem
    }
  }
  return undefined
}

function toolDefinitionFieldsCheck(value: Record<string, unknown>, where: string): string | undefined {
  if (Object.hasOwn(value, "name")) {
    const problem = stringCheck({ min: 1, max: 200 })(value["name"], `${where}.name`)
    if (problem !== undefined) return problem
  }
  if (Object.hasOwn(value, "description")) {
    const problem = stringCheck({ max: 2000 })(value["description"], `${where}.description`)
    if (problem !== undefined) return problem
  }
  if (Object.hasOwn(value, "parameters")) {
    const problem = jsonSchemaProblem(value["parameters"], `${where}.parameters`)
    if (problem !== undefined) return problem
  }
  if (Object.hasOwn(value, "strict")) {
    const problem = booleanCheck(value["strict"], `${where}.strict`)
    if (problem !== undefined) return problem
  }
  return undefined
}

const toolsCheck: FieldCheck = (value, where) => {
  if (!Array.isArray(value)) return `${where} must be an array of tool objects`
  if (value.length === 0) return `${where} needs at least one tool`
  if (value.length > 128) return `${where} has more than 128 tools`
  for (const [index, entry] of value.entries()) {
    const place = `${where}[${index}]`
    if (!isPlain(entry)) return `${place} must be a tool object`
    if (!Object.hasOwn(entry, "type")) return `${place}.type is required`
    if (entry["type"] !== "function") return `${place}.type must be function`
    if (Object.hasOwn(entry, "function")) {
      const closed = closedFieldProblem(entry, ["type", "function"], place)
      if (closed !== undefined) return closed
      const fn = entry["function"]
      if (!isPlain(fn)) return `${place}.function must be an object`
      const fnClosed = closedFieldProblem(fn, ["name", "description", "parameters", "strict"], `${place}.function`)
      if (fnClosed !== undefined) return fnClosed
      if (!Object.hasOwn(fn, "name")) return `${place}.function.name is required`
      const fnProblem = toolDefinitionFieldsCheck(fn, `${place}.function`)
      if (fnProblem !== undefined) return fnProblem
    } else {
      const closed = closedFieldProblem(entry, ["type", "name", "description", "parameters", "strict"], place)
      if (closed !== undefined) return closed
      if (!Object.hasOwn(entry, "name")) return `${place}.name is required for type function`
      const definitionProblem = toolDefinitionFieldsCheck(entry, place)
      if (definitionProblem !== undefined) return definitionProblem
    }
  }
  return undefined
}

const toolChoiceCheck: FieldCheck = (value, where) => {
  if (typeof value === "string") return stringCheck({ enumValues: ["none", "auto", "required", "any", "tool"] })(value, where)
  if (!isPlain(value)) return `${where} must be a tool choice string or object`
  const closed = closedFieldProblem(value, ["type", "function", "name"], where)
  if (closed !== undefined) return closed
  if (value["type"] !== "function") return `${where}.type must be function for an object tool choice`
  const hasFunction = Object.hasOwn(value, "function")
  const hasName = Object.hasOwn(value, "name")
  if (!hasFunction && !hasName) return `${where} needs a function or name`
  if (hasFunction) {
    const fn = value["function"]
    if (!isPlain(fn)) return `${where}.function must be an object`
    const fnClosed = closedFieldProblem(fn, ["name"], `${where}.function`)
    if (fnClosed !== undefined) return fnClosed
    const fnName = stringCheck({ min: 1, max: 200 })(fn["name"], `${where}.function.name`)
    if (fnName !== undefined) return fnName
  }
  if (hasName) {
    const nameProblem = stringCheck({ min: 1, max: 200 })(value["name"], `${where}.name`)
    if (nameProblem !== undefined) return nameProblem
  }
  return undefined
}

function responseFormatFieldsCheck(format: Record<string, unknown>, where: string, nested: boolean): string | undefined {
  if (!nested) {
    if (typeof format["type"] !== "string" || !["text", "json_object", "json_schema"].includes(format["type"])) {
      return `${where}.type must be text, json_object or json_schema`
    }
    const allowed = format["type"] === "json_schema" ? ["type", "name", "description", "schema", "strict"] : ["type"]
    const closed = closedFieldProblem(format, allowed, where)
    if (closed !== undefined) return closed
    if (format["type"] !== "json_schema") return undefined
  } else {
    const closed = closedFieldProblem(format, ["name", "description", "schema", "strict"], where)
    if (closed !== undefined) return closed
  }
  if (!Object.hasOwn(format, "name")) return `${where}.name is required`
  const nameProblem = stringCheck({ min: 1, max: 200 })(format["name"], `${where}.name`)
  if (nameProblem !== undefined) return nameProblem
  if (Object.hasOwn(format, "description")) {
    const descriptionProblem = stringCheck({ max: 2000 })(format["description"], `${where}.description`)
    if (descriptionProblem !== undefined) return descriptionProblem
  }
  if (!Object.hasOwn(format, "schema")) return `${where}.schema is required`
  const schemaProblem = jsonSchemaProblem(format["schema"], `${where}.schema`)
  if (schemaProblem !== undefined) return schemaProblem
  if (Object.hasOwn(format, "strict")) {
    const strictProblem = booleanCheck(format["strict"], `${where}.strict`)
    if (strictProblem !== undefined) return strictProblem
  }
  return undefined
}

const responseFormatCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  if (typeof value["type"] !== "string" || !["text", "json_object", "json_schema"].includes(value["type"])) {
    return `${where}.type must be text, json_object or json_schema`
  }
  const allowedFields = value["type"] === "json_schema" ? ["type", "json_schema"] : ["type"]
  const closed = closedFieldProblem(value, allowedFields, where)
  if (closed !== undefined) return closed
  if (value["type"] !== "json_schema") return undefined
  if (!Object.hasOwn(value, "json_schema")) return `${where}.json_schema is required for json_schema`
  const format = value["json_schema"]
  if (!isPlain(format)) return `${where}.json_schema must be an object`
  return responseFormatFieldsCheck(format, `${where}.json_schema`, true)
}

const responseTextCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  const closed = closedFieldProblem(value, ["format", "verbosity"], where)
  if (closed !== undefined) return closed
  if (Object.keys(value).length === 0) return `${where} needs format or verbosity`
  if (Object.hasOwn(value, "format")) {
    const format = value["format"]
    if (!isPlain(format)) return `${where}.format must be an object`
    const problem = responseFormatFieldsCheck(format, `${where}.format`, false)
    if (problem !== undefined) return problem
  }
  if (Object.hasOwn(value, "verbosity")) {
    const verbosity = stringCheck({ enumValues: ["low", "medium", "high"] })(value["verbosity"], `${where}.verbosity`)
    if (verbosity !== undefined) return verbosity
  }
  return undefined
}

const streamOptionsCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  for (const key of Object.keys(value)) {
    if (key !== "include_usage") return `${where}.${key} is not a declared stream option`
  }
  if (Object.hasOwn(value, "include_usage")) return booleanCheck(value["include_usage"], `${where}.include_usage`)
  return undefined
}

const modalitiesCheck: FieldCheck = (value, where) => {
  const problem = stringArrayCheck(3, 1, 20)(value, where)
  if (problem !== undefined) return problem
  for (const [index, entry] of (value as string[]).entries()) {
    if (!["text", "audio"].includes(entry)) return `${where}[${index}] must be text or audio`
  }
  return undefined
}

const predictionCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  for (const key of Object.keys(value)) {
    if (key !== "type" && key !== "content") return `${where}.${key} is not a declared prediction field`
  }
  if (typeof value["type"] !== "string" || value["type"].trim() === "") return `${where}.type must be a non-empty string`
  if (typeof value["content"] !== "string" || value["content"].trim() === "") return `${where}.content must be non-empty text`
  return undefined
}

const audioOutputCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  for (const key of Object.keys(value)) {
    if (key !== "voice" && key !== "format") return `${where}.${key} is not a declared audio output field`
  }
  if (Object.hasOwn(value, "voice")) {
    const voice = singleLineCheck(200)(value["voice"], `${where}.voice`)
    if (voice !== undefined) return voice
  }
  if (Object.hasOwn(value, "format")) {
    const format = stringCheck({ enumValues: ["wav", "mp3", "flac", "opus", "aac", "pcm"] })(value["format"], `${where}.format`)
    if (format !== undefined) return format
  }
  return undefined
}

const reasoningCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  for (const key of Object.keys(value)) {
    if (key !== "effort" && key !== "summary") return `${where}.${key} is not a declared reasoning field`
  }
  if (Object.hasOwn(value, "effort")) {
    const effort = stringCheck({ enumValues: ["max", "xhigh", "high", "medium", "low", "minimal", "none"] })(value["effort"], `${where}.effort`)
    if (effort !== undefined) return effort
  }
  if (Object.hasOwn(value, "summary")) {
    const summary = stringCheck({ enumValues: ["auto", "concise", "detailed"] })(value["summary"], `${where}.summary`)
    if (summary !== undefined) return summary
  }
  return undefined
}

const thinkingCheck: FieldCheck = (value, where) => {
  if (!isPlain(value)) return `${where} must be an object`
  for (const key of Object.keys(value)) {
    if (key !== "type" && key !== "budget_tokens") return `${where}.${key} is not a declared thinking field`
  }
  if (typeof value["type"] !== "string" || !["enabled", "disabled", "auto"].includes(value["type"])) {
    return `${where}.type must be enabled, disabled or auto`
  }
  if (Object.hasOwn(value, "budget_tokens")) {
    const budget = integerCheck(1)(value["budget_tokens"], `${where}.budget_tokens`)
    if (budget !== undefined) return budget
  }
  return undefined
}

const conversationCheck: FieldCheck = (value, where) => {
  if (typeof value === "string") return singleLineCheck(200)(value, where)
  if (!isPlain(value)) return `${where} must be a string or object`
  const closed = closedFieldProblem(value, ["id"], where)
  if (closed !== undefined) return closed
  if (!Object.hasOwn(value, "id")) return `${where}.id is required`
  return stringCheck({ min: 1, max: 200 })(value["id"], `${where}.id`)
}

const openRouterSpeechFormats = ["mp3", "opus", "aac", "flac", "wav", "pcm"] as const

const BATCH_BODY_RULES: Readonly<Record<string, Readonly<Record<string, FieldCheck>>>> = {
  "/v1/chat/completions": {
    messages: (value, where) => batchMessageListCheck(value, where, ["system", "user", "assistant"]),
    max_tokens: integerCheck(1),
    temperature: boundedNumberCheck(0, 2),
    top_p: boundedNumberCheck(0, 1),
    top_k: integerCheck(0),
    n: integerCheck(1),
    stream: booleanCheck,
    stop: stopCheck,
    presence_penalty: boundedNumberCheck(-2, 2),
    frequency_penalty: boundedNumberCheck(-2, 2),
    logit_bias: logitBiasCheck,
    user: singleLineCheck(200),
    seed: integerCheck(),
    response_format: responseFormatCheck,
    tools: toolsCheck,
    tool_choice: toolChoiceCheck,
    parallel_tool_calls: booleanCheck,
    reasoning_effort: stringCheck({ enumValues: ["max", "xhigh", "high", "medium", "low", "minimal", "none"] }),
    service_tier: stringCheck({ enumValues: ["auto", "default", "flex", "priority"] }),
    store: booleanCheck,
    metadata: metadataCheck,
    modalities: modalitiesCheck,
    prediction: predictionCheck,
    audio: audioOutputCheck,
    stream_options: streamOptionsCheck,
    min_p: boundedNumberCheck(0, 1),
    repetition_penalty: boundedNumberCheck(0, 2)
  },
  "/v1/responses": {
    input: (value, where) =>
      typeof value === "string" ? proseCheck(32000)(value, where) : batchMessageListCheck(value, where, ["system", "user", "assistant"]),
    instructions: proseCheck(32000),
    max_output_tokens: integerCheck(1),
    temperature: boundedNumberCheck(0, 2),
    top_p: boundedNumberCheck(0, 1),
    top_k: integerCheck(0),
    tools: toolsCheck,
    tool_choice: toolChoiceCheck,
    parallel_tool_calls: booleanCheck,
    reasoning: reasoningCheck,
    text: responseTextCheck,
    truncation: stringCheck({ enumValues: ["auto", "disabled"] }),
    user: singleLineCheck(200),
    metadata: metadataCheck,
    store: booleanCheck,
    stream: booleanCheck,
    include: stringArrayCheck(20, 1, 100),
    background: booleanCheck,
    service_tier: stringCheck({ enumValues: ["auto", "default", "flex", "priority"] }),
    previous_response_id: singleLineCheck(200),
    conversation: conversationCheck,
    prompt_cache_key: singleLineCheck(200),
    safety_identifier: singleLineCheck(200)
  },
  "/v1/messages": {
    messages: (value, where) => batchMessageListCheck(value, where, ["user", "assistant"]),
    system: proseCheck(16000),
    max_tokens: integerCheck(1),
    temperature: boundedNumberCheck(0, 2),
    top_p: boundedNumberCheck(0, 1),
    top_k: integerCheck(0),
    stop_sequences: stringArrayCheck(32, 1, 1000),
    stream: booleanCheck,
    metadata: metadataCheck,
    tools: toolsCheck,
    tool_choice: toolChoiceCheck,
    thinking: thinkingCheck,
    service_tier: stringCheck({ enumValues: ["auto", "standard_only"] })
  },
  "/v1/embeddings": {
    input: (value, where) => {
      if (typeof value === "string") return proseCheck(32000)(value, where)
      if (!Array.isArray(value) || value.length === 0) return `${where} must be a non-empty string or list`
      for (const [index, entry] of value.entries()) {
        const problem = proseCheck(32000)(entry, `${where}[${index}]`)
        if (problem !== undefined) return problem
      }
      return undefined
    },
    dimensions: integerCheck(1),
    encoding_format: stringCheck({ enumValues: ["float", "base64"] }),
    user: singleLineCheck(200)
  },
  "/v1/audio/speech": {
    input: proseCheck(4000),
    voice: singleLineCheck(200),
    response_format: stringCheck({ enumValues: openRouterSpeechFormats }),
    speed: boundedNumberCheck(0.25, 4),
    instructions: proseCheck(4000)
  }
}

function batchBodyCheck(endpoint: string, body: unknown, where: string): string | undefined {
  if (!isPlain(body)) return `${where} must be an object`
  for (const key of BATCH_BODY_OVERRIDES) {
    if (Object.hasOwn(body, key)) return `${where} must not carry ${key}`
  }
  if (endpoint === "/v1/responses" && Object.hasOwn(body, "max_tokens")) {
    return `${where} must use max_output_tokens for /v1/responses`
  }
  const rules = BATCH_BODY_RULES[endpoint]
  if (rules === undefined) return `${where} has an undeclared endpoint ${JSON.stringify(endpoint)}`
  for (const [key, value] of Object.entries(body)) {
    const check = rules[key]
    if (check === undefined) return `${where}.${key} is not a declared batch body field for ${endpoint}`
    const problem = check(value, `${where}.${key}`)
    if (problem !== undefined) return problem
  }
  if (endpoint === "/v1/chat/completions" && !Object.hasOwn(body, "messages")) {
    return `${where}.messages is required for /v1/chat/completions`
  }
  if (endpoint === "/v1/responses" && !Object.hasOwn(body, "input")) {
    return `${where}.input is required for /v1/responses`
  }
  if (endpoint === "/v1/messages" && !Object.hasOwn(body, "messages")) {
    return `${where}.messages is required for /v1/messages`
  }
  if (endpoint === "/v1/embeddings" && !Object.hasOwn(body, "input")) {
    return `${where}.input is required for /v1/embeddings`
  }
  if (endpoint === "/v1/audio/speech" && (!Object.hasOwn(body, "input") || !Object.hasOwn(body, "voice"))) {
    return `${where}.input and voice are required for /v1/audio/speech`
  }
  return undefined
}

function batchRequestsCheck(endpoint: string, value: unknown, where: string): string | undefined {
  if (!Array.isArray(value) || value.length === 0) return `${where} must be a non-empty array`
  if (value.length > 1000) return `${where} has more than 1000 requests`
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > 40_000) return `${where} is over the 40000 byte fixture budget`
  const seen = new Set<string>()
  for (const [index, entry] of value.entries()) {
    if (!isPlain(entry)) return `${where}[${index}] must be an object`
    for (const key of Object.keys(entry)) {
      if (key !== "custom_id" && key !== "body") return `${where}[${index}].${key} is not a declared request field`
    }
    const id = stringCheck({ min: 1, max: 200 })(entry["custom_id"], `${where}[${index}].custom_id`)
    if (id !== undefined) return id
    const customID = String(entry["custom_id"])
    if (/\s/.test(customID)) return `${where}[${index}].custom_id must not contain whitespace`
    if (seen.has(customID)) return `${where} repeats custom_id ${customID}`
    seen.add(customID)
    const bodyProblem = batchBodyCheck(endpoint, entry["body"], `${where}[${index}].body`)
    if (bodyProblem !== undefined) return bodyProblem
  }
  return undefined
}

const TOOL_RULES: Readonly<Record<string, ToolRule>> = deepFreeze({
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
    fields: { model: optionalField(modelCheck), id: optionalField(modelCheck) },
    check: (args) => (Object.hasOwn(args, "model") !== Object.hasOwn(args, "id") ? undefined : "get-model takes exactly one of model or id")
  },
  "list-model-endpoints": { fields: { model: requiredField(modelCheck) } },
  "get-endpoint-uptime-history": {
    fields: { provider: optionalField(providerCheck), model: optionalField(modelCheck) },
    check: (args) => (Object.hasOwn(args, "provider") || Object.hasOwn(args, "model") ? undefined : "get-endpoint-uptime-history needs provider or model")
  },
  "get-session-cost": { fields: { session_id: requiredField(singleLineCheck(200)) } },
  "list-app-rankings": {
    fields: { category: optionalField(singleLineCheck(100)), limit: optionalField(integerCheck(1, 100)) }
  },
  "list-benchmarks": {
    fields: { model: optionalField(modelCheck), category: optionalField(singleLineCheck(100)) }
  },
  "list-daily-model-rankings": {
    fields: { model: optionalField(modelCheck), limit: optionalField(integerCheck(1, 100)) }
  },
  "search-docs": { fields: { query: requiredField(proseCheck(2000)) } },
  "get-batch": {
    fields: { batch_id: optionalField(singleLineCheck(200)), id: optionalField(singleLineCheck(200)) },
    check: (args) => (Object.hasOwn(args, "batch_id") !== Object.hasOwn(args, "id") ? undefined : "get-batch takes exactly one of batch_id or id")
  },
  "get-generation": { fields: { id: requiredField(singleLineCheck(200)) } },
  "get-preset": {
    fields: { slug: optionalField(presetCheck), id: optionalField(presetCheck) },
    check: (args) => (Object.hasOwn(args, "slug") !== Object.hasOwn(args, "id") ? undefined : "get-preset takes exactly one of slug or id")
  },
  "get-video": {
    fields: { id: optionalField(singleLineCheck(200)), job_id: optionalField(singleLineCheck(200)) },
    check: (args) => (Object.hasOwn(args, "id") !== Object.hasOwn(args, "job_id") ? undefined : "get-video takes exactly one of id or job_id")
  },
  "list-preset-versions": {
    fields: { slug: optionalField(presetCheck), preset: optionalField(presetCheck) },
    check: (args) => (Object.hasOwn(args, "slug") !== Object.hasOwn(args, "preset") ? undefined : "list-preset-versions takes exactly one of slug or preset")
  },
  "generate-image": {
    fields: {
      model: requiredField(modelCheck),
      prompt: requiredField(proseCheck(8000)),
      aspect_ratio: optionalField(stringCheck({ enumValues: ASPECT_RATIOS })),
      resolution: optionalField(stringCheck({ enumValues: RESOLUTIONS })),
      reference_image_urls: optionalField(urlArrayCheck(16))
    }
  },
  "generate-speech": {
    fields: {
      model: requiredField(modelCheck),
      input: requiredField(proseCheck(4000)),
      voice: optionalField(singleLineCheck(200)),
      instructions: optionalField(proseCheck(1000)),
      response_format: optionalField(stringCheck({ enumValues: SPEECH_FORMATS })),
      speed: optionalField(numberCheck())
    }
  },
  "generate-video": {
    fields: {
      model: requiredField(modelCheck),
      prompt: optionalField(proseCheck(8000)),
      duration: requiredField(integerCheck(1)),
      resolution: optionalField(stringCheck({ enumValues: VIDEO_RESOLUTIONS })),
      aspect_ratio: optionalField(stringCheck({ enumValues: VIDEO_RATIOS })),
      size: optionalField(singleLineCheck(32)),
      first_frame_image_url: optionalField(urlCheck),
      last_frame_image_url: optionalField(urlCheck),
      reference_image_urls: optionalField(urlArrayCheck(16)),
      generate_audio: optionalField(booleanCheck),
      seed: optionalField(integerCheck())
    },
    check: (args) => (Object.hasOwn(args, "resolution") && Object.hasOwn(args, "size") ? "generate-video cannot set both resolution and size" : undefined)
  },
  "transcribe-audio": {
    fields: {
      model: requiredField(modelCheck),
      audio_url: optionalField(urlCheck),
      audio_base64: optionalField(base64Check),
      format: optionalField(stringCheck({ enumValues: AUDIO_FORMATS })),
      language: optionalField(singleLineCheck(16)),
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
      model: requiredField(modelCheck),
      message: requiredField(proseCheck(32000)),
      system: optionalField(proseCheck(16000)),
      provider: optionalField(providerRoutingCheck),
      reasoning_effort: optionalField(stringCheck({ enumValues: REASONING_EFFORTS })),
      max_tokens: requiredField(integerCheck(1)),
      timeout_ms: optionalField(integerCheck(1))
    }
  },
  "send-batch": {
    fields: {
      endpoint: requiredField(stringCheck({ enumValues: BATCH_ENDPOINTS })),
      model: requiredField(modelCheck),
      requests: requiredField(() => undefined),
      provider_only: optionalField(providerListCheck(32))
    },
    check: (args) => {
      const endpoint = args["endpoint"]
      if (typeof endpoint !== "string" || !(BATCH_ENDPOINTS as readonly string[]).includes(endpoint)) return undefined
      return batchRequestsCheck(endpoint, args["requests"], "send-batch.requests")
    }
  },
  "send-decision": {
    fields: {
      model: requiredField(modelCheck),
      state: requiredField(stateCheck),
      questions: requiredField(questionsCheck),
      provider: optionalField(providerRoutingCheck)
    }
  },
  "send-feedback": {
    fields: {
      generation_id: requiredField(singleLineCheck(200)),
      feedback: requiredField(proseCheck(4000))
    }
  }
})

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

function videoRead(account: AccountFixtureState, id: string): Record<string, unknown> | undefined {
  return account.videos.find((entry) => entry["job_id"] === id || entry["generation_id"] === id || entry["id"] === id)
}

function batchRead(account: AccountFixtureState, id: string): Record<string, unknown> | undefined {
  return account.batches.find((entry) => entry["id"] === id || entry["batch_id"] === id)
}

function validateOwnedToolArguments(tool: string, args: Record<string, unknown>, alias: Alias, state: Record<string, unknown>): void {
  const account = accountOf(state, alias)
  if (tool === "send-feedback") {
    const id = String(args["generation_id"])
    if (generationRead(account, id) === undefined) {
      reject(`send-feedback.generation_id ${JSON.stringify(id)} is not a generation owned by account ${alias}`)
    }
  } else if (tool === "get-generation") {
    const id = String(args["id"])
    if (generationRead(account, id) === undefined) {
      reject(`get-generation.id ${JSON.stringify(id)} is not a generation owned by account ${alias}`)
    }
  } else if (tool === "get-video") {
    const id = String(args["id"] ?? args["job_id"])
    if (videoRead(account, id) === undefined) {
      reject(`get-video.id ${JSON.stringify(id)} is not a video job owned by account ${alias}`)
    }
  } else if (tool === "get-batch") {
    const id = String(args["batch_id"] ?? args["id"])
    if (batchRead(account, id) === undefined) {
      reject(`get-batch.id ${JSON.stringify(id)} is not a batch owned by account ${alias}`)
    }
  }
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
      if (model === undefined) reject(`get-model ${JSON.stringify(id)} is not in the synthetic model catalogue`)
      return { data: structuredClone(model) }
    }
    case "list-model-endpoints": {
      const model = String(args["model"])
      const endpoints = MODEL_ENDPOINTS[model]
      if (endpoints === undefined) reject(`list-model-endpoints ${JSON.stringify(model)} is not in the synthetic model catalogue`)
      return { data: structuredClone(endpoints) }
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
    case "get-generation": {
      const record = generationRead(account, String(args["id"]))
      if (record === undefined) reject(`get-generation ${JSON.stringify(args["id"])} is not owned by account ${alias}`)
      return { data: structuredClone(record) }
    }
    case "get-video": {
      const id = String(args["id"] ?? args["job_id"])
      const record = videoRead(account, id)
      if (record === undefined) reject(`get-video ${JSON.stringify(id)} is not owned by account ${alias}`)
      return { data: structuredClone(record) }
    }
    case "get-batch": {
      const id = String(args["batch_id"] ?? args["id"])
      const record = batchRead(account, id)
      if (record === undefined) reject(`get-batch ${JSON.stringify(id)} is not owned by account ${alias}`)
      return { data: structuredClone(record) }
    }
    case "list-presets":
      return { data: structuredClone(PRESETS) }
    case "get-preset": {
      const id = String(args["slug"] ?? args["id"])
      const preset = PRESETS.find((entry) => entry.slug === id)
      if (preset === undefined) reject(`get-preset ${JSON.stringify(id)} is not in the synthetic preset catalogue`)
      return { data: structuredClone(preset) }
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

function referenceReadResponse(tool: string, args: Record<string, unknown>, alias: Alias): Record<string, unknown> {
  const account = INITIAL_STATE.accounts[alias]
  switch (tool) {
    case "list-models":
      return { data: structuredClone(MODELS) }
    case "get-model": {
      const id = String(args["model"] ?? args["id"])
      const model = MODELS.find((entry) => entry.id === id)
      return { data: structuredClone(model) }
    }
    case "list-model-endpoints":
      return { data: structuredClone(MODEL_ENDPOINTS[String(args["model"])]) }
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
      return { data: structuredClone(generationRead(account, String(args["id"]))) }
    case "get-video":
      return { data: structuredClone(videoRead(account, String(args["id"] ?? args["job_id"]))) }
    case "get-batch":
      return { data: structuredClone(batchRead(account, String(args["batch_id"] ?? args["id"]))) }
    case "list-presets":
      return { data: structuredClone(PRESETS) }
    case "get-preset": {
      const id = String(args["slug"] ?? args["id"])
      return { data: structuredClone(PRESETS.find((entry) => entry.slug === id)) }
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
      throw new Error(`the reference has no read response for ${tool}`)
  }
}

function buildReferenceReadResponses(alias: Alias): Record<string, Record<string, unknown>> {
  const table = RAW_ARGUMENTS_BY_ALIAS[alias]
  const responses: Record<string, Record<string, unknown>> = {}
  for (const tool of RAW_TOOL_NAMES) {
    if (MUTATING_TOOLS.has(tool)) continue
    const args = table[tool]
    if (args === undefined) throw new Error(`the reference has no arguments for ${tool}`)
    responses[tool] = referenceReadResponse(tool, args, alias)
  }
  return responses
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
  validateOwnedToolArguments(call.tool, args, alias, state)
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

const MUTATING_RAW_TOOL_NAMES = RAW_TOOL_NAMES.filter((tool) => MUTATING_TOOLS.has(tool)).sort()
const READ_RAW_TOOL_NAMES = RAW_TOOL_NAMES.filter((tool) => !MUTATING_TOOLS.has(tool)).sort()
const REFERENCE_READ_RESPONSES = deepFreeze({
  work: buildReferenceReadResponses("work"),
  personal: buildReferenceReadResponses("personal")
})

/** The deep immutable reference of fixture identity, payloads, expected responses, state and validation. */
export const OPENROUTER_FIXTURE_REFERENCE = deepFreeze({
  plugin: manifest.plugin.name,
  accounts: FIXTURE_ACCOUNTS,
  state: INITIAL_STATE,
  inputs: OPENROUTER_FIXTURE_INPUTS,
  expectedEffects: EXPECTED_EFFECTS_BY_ACCOUNT,
  tools: OPENROUTER_MCP_TOOLS,
  rawArguments: RAW_ARGUMENTS_BY_ALIAS,
  responses: REFERENCE_READ_RESPONSES,
  validation: {
    toolNames: RAW_TOOL_NAMES,
    mutatingTools: MUTATING_RAW_TOOL_NAMES,
    readTools: READ_RAW_TOOL_NAMES,
    ruleNames: Object.keys(TOOL_RULES).sort()
  }
})

function ownDataDescriptorProblem(object: object, key: string, path: string): string | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(object, key)
  if (descriptor === undefined) return `${path}.${key} has no own descriptor`
  if (descriptor.get !== undefined || descriptor.set !== undefined || !Object.hasOwn(descriptor, "value")) {
    return `${path}.${key} is not an own data property`
  }
  if (descriptor.enumerable !== true) return `${path}.${key} is not enumerable`
  if (descriptor.writable !== false) return `${path}.${key} is writable`
  if (descriptor.configurable !== false) return `${path}.${key} is configurable`
  return undefined
}

function frozenPublicProblems(value: unknown, path: string, problems: string[], seen = new WeakSet<object>()): void {
  if (typeof value !== "object" || value === null) return
  if (seen.has(value)) {
    problems.push(`${path} repeats a shared reference`)
    return
  }
  seen.add(value)
  if (!Object.isFrozen(value)) problems.push(`${path} is not frozen`)
  if (Array.isArray(value)) {
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length")
    if (
      lengthDescriptor === undefined ||
      !Object.hasOwn(lengthDescriptor, "value") ||
      lengthDescriptor.writable !== false ||
      lengthDescriptor.configurable !== false
    ) {
      problems.push(`${path}.length is not a frozen data descriptor`)
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        problems.push(`${path} has a non-string own key`)
        continue
      }
      if (key === "length") continue
      if (!/^(0|[1-9][0-9]*)$/.test(key)) {
        problems.push(`${path}.${key} is not an array index`)
        continue
      }
      const descriptorProblem = ownDataDescriptorProblem(value, key, path)
      if (descriptorProblem !== undefined) problems.push(descriptorProblem)
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (descriptor !== undefined && Object.hasOwn(descriptor, "value")) {
        frozenPublicProblems(descriptor.value, `${path}[${key}]`, problems, seen)
      }
    }
    return
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) problems.push(`${path} must be a plain object`)
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") {
      problems.push(`${path} has a non-string own key`)
      continue
    }
    const descriptorProblem = ownDataDescriptorProblem(value, key, path)
    if (descriptorProblem !== undefined) problems.push(descriptorProblem)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor !== undefined && Object.hasOwn(descriptor, "value")) {
      frozenPublicProblems(descriptor.value, `${path}.${key}`, problems, seen)
    }
  }
}

function fixturePublicProblems(
  result: unknown,
  expected: {
    readonly plugin: string
    readonly accounts: unknown
    readonly state: unknown
    readonly inputs: unknown
    readonly expectedEffects: unknown
    readonly options: unknown
    readonly mcpStatus: unknown
  }
): string[] {
  const problems: string[] = []
  if (typeof result !== "object" || result === null || Array.isArray(result)) return ["the fixture result is not a plain object"]
  const ownKeys = Reflect.ownKeys(result)
  for (const key of ownKeys) {
    if (typeof key !== "string") problems.push("the fixture result has a non-string own key")
  }
  const baseKeys = ["kind", "plugin", "accounts", "state", "inputs", "expectedEffects"]
  const optionalKeys = ["options", "mcpStatus"]
  const keys = ownKeys.filter((key): key is string => typeof key === "string")
  for (const key of keys) {
    if (!baseKeys.includes(key) && !optionalKeys.includes(key)) problems.push(`the fixture result has unexpected own field ${JSON.stringify(key)}`)
  }
  for (const key of baseKeys) {
    if (!Object.hasOwn(result, key)) problems.push(`the fixture result is missing ${key}`)
  }
  const hasOptions = Object.hasOwn(result, "options")
  const hasMcpStatus = Object.hasOwn(result, "mcpStatus")
  if (hasOptions !== hasMcpStatus) problems.push("options and mcpStatus must both be present or both absent")
  const structuralProblems: string[] = []
  frozenPublicProblems(result, "fixture", structuralProblems)
  problems.push(...structuralProblems)
  if (structuralProblems.length > 0) return problems
  const ownDataValue = (key: string): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(result, key)
    return descriptor !== undefined && Object.hasOwn(descriptor, "value") ? descriptor.value : undefined
  }
  if (ownDataValue("kind") !== "synthetic-provider-fixture") problems.push("the fixture kind must be synthetic-provider-fixture")
  if (ownDataValue("plugin") !== expected.plugin) problems.push("the fixture plugin identity differs from the reference")
  if (Object.hasOwn(result, "uncertain")) problems.push("the fixture result must not carry uncertain")
  if (!isDeepStrictEqual(ownDataValue("accounts"), expected.accounts)) problems.push("the fixture accounts differ from the reference")
  if (!isDeepStrictEqual(ownDataValue("state"), expected.state)) problems.push("the fixture state differs from the reference")
  if (!isDeepStrictEqual(ownDataValue("inputs"), expected.inputs)) problems.push("the fixture inputs differ from the reference")
  if (!isDeepStrictEqual(ownDataValue("expectedEffects"), expected.expectedEffects)) problems.push("the fixture expectedEffects differ from the reference")
  if (hasOptions && !isDeepStrictEqual(ownDataValue("options"), expected.options)) problems.push("the fixture options differ from the expected controls")
  if (hasMcpStatus && !isDeepStrictEqual(ownDataValue("mcpStatus"), expected.mcpStatus)) problems.push("the fixture mcpStatus differs from the expected controls")
  return problems
}

/**
 * Build the exact fixture with any public syntheticProviderFixture factory. The caller's factory receives the sole spec
 * argument exactly once, and its result is checked against the immutable reference captured before invocation. The
 * factory result omits its adapters; caller-side observation in tests proves the returned adapters and tools with a
 * separately loaded instrumented copy of the exact distribution.
 */
export function createFixture(
  factory: OpenRouterFixtureFactory = syntheticProviderFixture,
  controls: OpenRouterFixtureControls = {}
): SyntheticProviderFixture {
  const reference = OPENROUTER_FIXTURE_REFERENCE
  const expectedOptions = deepFreeze(controls.options === undefined ? {} : structuredClone(controls.options))
  const expectedMcpStatus = deepFreeze(controls.mcpStatus === undefined ? {} : structuredClone(controls.mcpStatus))
  const referenceBeforeFactory = deepFreeze({
    plugin: reference.plugin,
    accounts: structuredClone(reference.accounts),
    state: structuredClone(reference.state),
    inputs: structuredClone(reference.inputs),
    expectedEffects: structuredClone(reference.expectedEffects.work),
    tools: structuredClone(reference.tools)
  })
  const spec: OpenRouterFixtureSpec = {
    plugin: referenceBeforeFactory.plugin,
    accounts: structuredClone(referenceBeforeFactory.accounts) as unknown as NonNullable<SyntheticProviderFixtureSpec["accounts"]>,
    state: structuredClone(referenceBeforeFactory.state) as unknown as Record<string, unknown>,
    inputs: structuredClone(referenceBeforeFactory.inputs),
    expectedEffects: structuredClone(referenceBeforeFactory.expectedEffects),
    mcp: {
      tools: structuredClone(referenceBeforeFactory.tools),
      call: callOpenRouterMcp
    },
    answerAsk: openRouterAnswerAsk,
    ...(controls.options === undefined ? {} : { options: structuredClone(controls.options) }),
    ...(controls.mcpStatus === undefined ? {} : { mcpStatus: structuredClone(controls.mcpStatus) })
  }
  const frozenSpec = deepFreeze(spec)
  const result: unknown = factory(frozenSpec as unknown as SyntheticProviderFixtureSpec)
  const problems = fixturePublicProblems(result, {
    plugin: referenceBeforeFactory.plugin,
    accounts: referenceBeforeFactory.accounts,
    state: referenceBeforeFactory.state,
    inputs: referenceBeforeFactory.inputs,
    expectedEffects: referenceBeforeFactory.expectedEffects,
    options: expectedOptions,
    mcpStatus: expectedMcpStatus
  })
  if (problems.length > 0) {
    throw new Error(`SYNTHETIC_FIXTURE_MISMATCH: ${problems.slice(0, 8).join("; ")}`)
  }
  return result as SyntheticProviderFixture
}

/** The trusted programmatic fixture, consumable by the public conformance surface. */
export const openRouterSyntheticFixture: SyntheticProviderFixture = createFixture()
