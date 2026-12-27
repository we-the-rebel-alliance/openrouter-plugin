/**
 * The four bounded media spend actions: an image, speech, a video job and a transcription.
 *
 * Each is one `plan_*` method and one `commit_*` method over the OpenRouter MCP tool its action declares. The preview
 * checks the person's input with the same functions the commit re-runs on the plan's own values, and answers the exact
 * tool input the commit sends, its target, private payload fields, routing and hard, measurable request bound. The
 * commit resolves its account from the plan, enforces the same request, target and bound, and runs OpenRouter's tool
 * once after the register's forced confirmation.
 *
 * Every vendor parameter keeps its own name and type: `aspect_ratio`, `resolution`, `reference_image_urls`,
 * `first_frame_image_url`, `last_frame_image_url`, `response_format`, `audio_base64`, `timestamps` and `diarize` are
 * OpenRouter's, never renamed here. A value outside the vendor's schema is refused before a plan exists, and the commit
 * refuses the same value again rather than sending a call nobody confirmed. A call that cannot state a hard bound is
 * refused rather than spent: video requires `duration`. A transcription with `audio_url` is accepted with length unknown
 * in the preview.
 */
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { COMMIT_INPUT, type MethodCall, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { answerText, mediaFromAnswer, stringAt } from "../provider/answer.ts"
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
  checkBudget,
  invalid,
  modelOf,
  onlyKeys,
  optionalBool,
  optionalEnum,
  optionalInteger,
  optionalPositive,
  optionalProse,
  optionalText,
  optionalUrl,
  optionalUrls,
  requiredInteger,
  requiredProse,
  requiredText,
} from "./validate.ts"
import type { HandlerRuntime } from "./index.ts"

/** The image aspect ratios OpenRouter's `generate-image` accepts, in its own order. */
const ASPECT_RATIOS = [
  "1:1", "1:2", "1:3", "1:4", "1:8", "2:1", "2:3", "3:1", "2.35:1", "3:2", "3:4", "4:1", "4:3", "4:5", "5:2",
  "5:4", "5:7", "7:5", "8:1", "9:16", "16:9", "9:19.5", "19.5:9", "9:20", "20:9", "9:21", "21:9", "auto",
] as const
/** The image resolution tiers `generate-image` accepts. */
const RESOLUTIONS = ["512", "768", "1K", "1.5K", "2K", "4K"] as const
/** The video resolutions `generate-video` accepts. */
const VIDEO_RESOLUTIONS = ["360p", "480p", "720p", "768p", "1080p", "1K", "2K", "4K"] as const
/** The video aspect ratios `generate-video` accepts. */
const VIDEO_RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9", "9:21"] as const
/** The audio containers `transcribe-audio` accepts. */
const AUDIO_FORMATS = ["wav", "mp3", "flac", "m4a", "ogg", "webm", "aac"] as const
/** The speech output formats `generate-speech` accepts. */
const SPEECH_FORMATS = ["mp3", "pcm"] as const
/** The timestamp kinds `transcribe-audio` accepts. */
const TIMESTAMPS = ["segment", "word"] as const

/** The most characters a prompt, an instruction line or a speech input may take. */
const PROMPT_MAX = 8_000
const INSTRUCTIONS_MAX = 1_000
const SPEECH_MAX = 4_000
/** The most base64 audio characters one request may carry, inside the plan's own budget. */
const AUDIO_MAX = 44_000

/** A media output: the account, the model, whatever id, link, file/image part, note or text the vendor reported, and no trusted fact. */
const MEDIA_OUTPUT: JsonSchema = {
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
    links: {
      type: "array",
      title: "Links",
      items: {
        type: "object",
        properties: {
          field: { type: "string", minLength: 1 },
          url: { type: "string", minLength: 1, maxLength: 4096 },
        },
        required: ["field", "url"],
        additionalProperties: false,
      },
    },
    parts: {
      type: "array",
      title: "Media parts",
      items: {
        type: "object",
        properties: {
          field: { type: "string", minLength: 1 },
          part: { type: "object" },
        },
        required: ["field", "part"],
        additionalProperties: false,
      },
    },
    note: { type: "string", minLength: 1, maxLength: 500 },
    usage: USAGE_SCHEMA,
    trust: { type: "string", enum: [TRUST] },
  },
  required: ["account", "model", "trust"],
  additionalProperties: false,
}

/** The identity and media fields every media output reads from the vendor's answer, by its own names. */
function reported(model: string, account: string, answer: ToolResult): {
  readonly fields: Record<string, unknown>
  readonly hasMedia: boolean
} {
  const id = stringAt(answer, ["id"], 200)
  const generationID = stringAt(answer, ["generation_id"], 200)
  const jobID = stringAt(answer, ["job_id"], 200)
  const batchID = stringAt(answer, ["batch_id"], 200)
  const status = stringAt(answer, ["status"], 100)
  const media = mediaFromAnswer(answer)
  const hasMedia = media.links.length > 0 || media.parts.length > 0
  return {
    hasMedia,
    fields: {
      account,
      model,
      trust: TRUST,
      ...(id === undefined ? {} : { id }),
      ...(generationID === undefined ? {} : { generation_id: generationID }),
      ...(jobID === undefined ? {} : { job_id: jobID }),
      ...(batchID === undefined ? {} : { batch_id: batchID }),
      ...(status === undefined ? {} : { status }),
      ...(media.links.length === 0 ? {} : { links: media.links }),
      ...(media.parts.length === 0 ? {} : { parts: media.parts }),
      ...(media.note === undefined ? {} : { note: media.note }),
    },
  }
}

/** The one media model field, which every media action names the same way. */
const MODEL_FIELD = {
  type: "string",
  title: "Model",
  minLength: 1,
  maxLength: 200,
} as const

/** Media tools have no provider-routing input: name the default routing openly. */
function mediaRouting(model: string): string {
  return `Model default: OpenRouter routes to providers serving ${model}; no per-provider restriction is set`
}

// ── openrouter.image ────────────────────────────────────────────────────

const IMAGE_KEYS = ["model", "prompt", "aspect_ratio", "resolution", "reference_image_urls"] as const

const IMAGE_INPUT: JsonSchema = {
  type: "object",
  properties: {
    model: { ...MODEL_FIELD, description: "The image model slug, from list-models with output_modalities image." },
    prompt: { type: "string", title: "Prompt", minLength: 1, maxLength: PROMPT_MAX, description: "What the image should show, exactly as it is sent." },
    aspect_ratio: { type: "string", title: "Aspect ratio", enum: [...ASPECT_RATIOS], description: "The image's shape; the provider clamps it to what the model supports." },
    resolution: { type: "string", title: "Resolution", enum: [...RESOLUTIONS], description: "The resolution tier; omit it for the model's default." },
    reference_image_urls: {
      type: "array",
      title: "Reference images",
      maxItems: 16,
      items: { type: "string", maxLength: 2048 },
      description: "https or data URLs for image-to-image, referred to in the prompt as image 1, image 2, and so on. Only for models that accept them.",
    },
  },
  required: ["model", "prompt"],
  additionalProperties: false,
}

/** The image request, checked: the same function the commit re-runs on the plan's values. */
function imageRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, IMAGE_KEYS)
  const model = modelOf(input.model)
  const prompt = requiredProse(input.prompt, "prompt", PROMPT_MAX)
  const aspect = optionalEnum(input, "aspect_ratio", ASPECT_RATIOS)
  const resolution = optionalEnum(input, "resolution", RESOLUTIONS)
  const references = optionalUrls(input, "reference_image_urls", 16)
  const request = {
    model,
    prompt,
    ...(aspect === undefined ? {} : { aspect_ratio: aspect }),
    ...(resolution === undefined ? {} : { resolution }),
    ...(references === undefined ? {} : { reference_image_urls: references }),
  }
  checkBudget(request)
  return request
}

function describeImage(account: string, request: Readonly<Record<string, unknown>>): Disclosure {
  const model = String(request.model)
  const prompt = String(request.prompt)
  const refs = Array.isArray(request.reference_image_urls) ? request.reference_image_urls.length : 0
  const routing = mediaRouting(model)
  const spend_bound: SpendBound = {
    calls: 1,
    unit: "images",
    max: 1,
    detail: `one image generation from a ${prompt.length}-character prompt with ${refs} reference image URL${refs === 1 ? "" : "s"}`,
  }
  return disclosureOf(account, "generate-image", model, request as Record<string, unknown>, routing, ["prompt", "reference_image_urls"], spend_bound)
}

function imagePlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = imageRequest(input)
  const disclosure = describeImage(account, request)
  const model = String(request.model)
  return planAnswer(
    "commit_image",
    { account, model, trust: TRUST, ...disclosure },
    changeLines(disclosure.target, disclosure, disclosure.spend_bound),
    costLine(disclosure.spend_bound, disclosure.routing),
    reachesOf(account, disclosure.routing),
  )
}

// ── openrouter.speech ───────────────────────────────────────────────────

const SPEECH_KEYS = ["model", "input", "voice", "instructions", "response_format", "speed"] as const

const SPEECH_INPUT: JsonSchema = {
  type: "object",
  properties: {
    model: { ...MODEL_FIELD, description: "The speech model slug, from list-models with output_modalities audio." },
    input: { type: "string", title: "Text", minLength: 1, maxLength: SPEECH_MAX, description: "The text to synthesise, exactly as it is spoken." },
    voice: { type: "string", title: "Voice", maxLength: 200, description: "A voice identifier the model lists in supported_voices. Omit it for the model's default." },
    instructions: { type: "string", title: "Delivery", maxLength: INSTRUCTIONS_MAX, description: "Delivery guidance such as tone, pace or accent, for models that honour it." },
    response_format: { type: "string", title: "Format", enum: [...SPEECH_FORMATS], description: "The audio format; omit it for mp3." },
    speed: { type: "number", title: "Speed", description: "A playback speed multiplier, for models that honour it." },
  },
  required: ["model", "input"],
  additionalProperties: false,
}

function speechRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, SPEECH_KEYS)
  const model = modelOf(input.model)
  const text = requiredProse(input.input, "input", SPEECH_MAX)
  const voice = optionalText(input, "voice", 200)
  const instructions = optionalProse(input, "instructions", INSTRUCTIONS_MAX)
  const format = optionalEnum(input, "response_format", SPEECH_FORMATS)
  const speed = optionalPositive(input, "speed")
  const request = {
    model,
    input: text,
    ...(voice === undefined ? {} : { voice }),
    ...(instructions === undefined ? {} : { instructions }),
    ...(format === undefined ? {} : { response_format: format }),
    ...(speed === undefined ? {} : { speed }),
  }
  checkBudget(request)
  return request
}

function describeSpeech(account: string, request: Readonly<Record<string, unknown>>): Disclosure {
  const model = String(request.model)
  const text = String(request.input)
  const routing = mediaRouting(model)
  const spend_bound: SpendBound = {
    calls: 1,
    unit: "input_characters",
    max: text.length,
    detail: `one speech synthesis from ${text.length} input characters (at most ${SPEECH_MAX})`,
  }
  return disclosureOf(account, "generate-speech", model, request as Record<string, unknown>, routing, ["input", "instructions", "voice"], spend_bound)
}

function speechPlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = speechRequest(input)
  const disclosure = describeSpeech(account, request)
  const model = String(request.model)
  return planAnswer(
    "commit_speech",
    { account, model, trust: TRUST, ...disclosure },
    changeLines(disclosure.target, disclosure, disclosure.spend_bound),
    costLine(disclosure.spend_bound, disclosure.routing),
    reachesOf(account, disclosure.routing),
  )
}

// ── openrouter.video ────────────────────────────────────────────────────

const VIDEO_KEYS = [
  "model",
  "prompt",
  "duration",
  "resolution",
  "aspect_ratio",
  "size",
  "first_frame_image_url",
  "last_frame_image_url",
  "reference_image_urls",
  "generate_audio",
  "seed",
] as const

const VIDEO_INPUT: JsonSchema = {
  type: "object",
  properties: {
    model: { ...MODEL_FIELD, description: "The video model slug, from list-models with output_modalities video." },
    prompt: { type: "string", title: "Prompt", maxLength: PROMPT_MAX, description: "What the video should show; optional only for image-to-video models." },
    duration: { type: "integer", title: "Duration", minimum: 1, description: "Required length in seconds, within the model's own range; it is the hard video-second bound." },
    resolution: { type: "string", title: "Resolution", enum: [...VIDEO_RESOLUTIONS], description: "The output resolution; pair it with an aspect ratio, or use size instead." },
    aspect_ratio: { type: "string", title: "Aspect ratio", enum: [...VIDEO_RATIOS], description: "The video's shape." },
    size: { type: "string", title: "Size", maxLength: 32, description: "An exact WIDTHxHEIGHT size such as 1280x720, instead of a resolution and an aspect ratio." },
    first_frame_image_url: { type: "string", title: "First frame", maxLength: 2048, description: "The https or data URL the video starts from, for models that accept frame images." },
    last_frame_image_url: { type: "string", title: "Last frame", maxLength: 2048, description: "The https or data URL the video ends on, for models that accept last frames." },
    reference_image_urls: {
      type: "array",
      title: "Reference images",
      maxItems: 16,
      items: { type: "string", maxLength: 2048 },
      description: "https or data URLs referred to in the prompt as image 1, image 2, and so on.",
    },
    generate_audio: { type: "boolean", title: "Generate audio", description: "Also generate audio, when the model can." },
    seed: { type: "integer", title: "Seed", description: "A seed for repeatable output, when the model honours it." },
  },
  required: ["model", "duration"],
  additionalProperties: false,
}

function videoRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, VIDEO_KEYS)
  const model = modelOf(input.model)
  const prompt = optionalProse(input, "prompt", PROMPT_MAX)
  const duration = requiredInteger(input, "duration", 1, Number.MAX_SAFE_INTEGER)
  const resolution = optionalEnum(input, "resolution", VIDEO_RESOLUTIONS)
  const aspect = optionalEnum(input, "aspect_ratio", VIDEO_RATIOS)
  const size = optionalText(input, "size", 32)
  const first = optionalUrl(input, "first_frame_image_url")
  const last = optionalUrl(input, "last_frame_image_url")
  const references = optionalUrls(input, "reference_image_urls", 16)
  const audio = optionalBool(input, "generate_audio")
  const seed = optionalInteger(input, "seed", Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)
  if (resolution !== undefined && size !== undefined) {
    throw invalid("the request sets both resolution and size", "Pass resolution with aspect_ratio, or size alone.")
  }
  const request = {
    model,
    ...(prompt === undefined ? {} : { prompt }),
    duration,
    ...(resolution === undefined ? {} : { resolution }),
    ...(aspect === undefined ? {} : { aspect_ratio: aspect }),
    ...(size === undefined ? {} : { size }),
    ...(first === undefined ? {} : { first_frame_image_url: first }),
    ...(last === undefined ? {} : { last_frame_image_url: last }),
    ...(references === undefined ? {} : { reference_image_urls: references }),
    ...(audio === undefined ? {} : { generate_audio: audio }),
    ...(seed === undefined ? {} : { seed }),
  }
  checkBudget(request)
  return request
}

function describeVideo(account: string, request: Readonly<Record<string, unknown>>): Disclosure {
  const model = String(request.model)
  const duration = Number(request.duration)
  const routing = mediaRouting(model)
  const spend_bound: SpendBound = {
    calls: 1,
    unit: "video_seconds",
    max: duration,
    detail: `one video job capped at ${duration} seconds`,
  }
  return disclosureOf(
    account,
    "generate-video",
    model,
    request as Record<string, unknown>,
    routing,
    ["prompt", "first_frame_image_url", "last_frame_image_url", "reference_image_urls"],
    spend_bound,
  )
}

function videoPlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = videoRequest(input)
  const disclosure = describeVideo(account, request)
  const model = String(request.model)
  return planAnswer(
    "commit_video",
    { account, model, trust: TRUST, ...disclosure },
    [
      ...changeLines(disclosure.target, disclosure, disclosure.spend_bound),
      "A video job can take minutes; starting another job bills again, so poll get-video with its job id instead.",
    ],
    costLine(disclosure.spend_bound, disclosure.routing),
    reachesOf(account, disclosure.routing),
  )
}

// ── openrouter.transcription ────────────────────────────────────────────

const TRANSCRIPTION_KEYS = ["model", "audio_url", "audio_base64", "format", "language", "timestamps", "diarize"] as const

const TRANSCRIPTION_INPUT: JsonSchema = {
  type: "object",
  properties: {
    model: { ...MODEL_FIELD, description: "The transcription model slug, such as openai/whisper-large-v3." },
    audio_url: { type: "string", title: "Audio URL", maxLength: 2048, description: "The https or data URL of the audio; length unknown at preview." },
    audio_base64: { type: "string", title: "Audio bytes", minLength: 4, maxLength: AUDIO_MAX, description: "Base64 audio for small clips only; it requires format." },
    format: { type: "string", title: "Format", enum: [...AUDIO_FORMATS], description: "The audio container; required with audio_base64, and optional with audio_url." },
    language: { type: "string", title: "Language", maxLength: 16, description: "An ISO-639-1 language hint such as en; detected when omitted." },
    timestamps: { type: "string", title: "Timestamps", enum: [...TIMESTAMPS], description: "Return timestamped segments or words; omit it for plain text." },
    diarize: { type: "boolean", title: "Label speakers", description: "Label speakers, for models that support diarisation." },
  },
  required: ["model"],
  additionalProperties: false,
}

function transcriptionRequest(input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  onlyKeys(input, TRANSCRIPTION_KEYS)
  const model = modelOf(input.model)
  const audioUrl = optionalUrl(input, "audio_url")
  const hasBase64 = Object.hasOwn(input, "audio_base64")
  if (audioUrl === undefined && !hasBase64) {
    throw invalid("the request carries no audio", "Pass audio_url, or audio_base64 with format.")
  }
  if (audioUrl !== undefined && hasBase64) {
    throw invalid("the request carries both audio_url and audio_base64", "Pass one of audio_url or audio_base64, not both.")
  }
  const audio = hasBase64 ? requiredText(input, "audio_base64", AUDIO_MAX) : undefined
  if (audio !== undefined && audio.length < 4) {
    throw invalid("audio_base64 is too short to decode", "Pass base64 audio of at least 4 characters with format.")
  }
  if (audio !== undefined && !Object.hasOwn(input, "format")) {
    throw invalid("audio_base64 is set without format", "Pass format with audio_base64, such as wav or mp3.")
  }
  const format = optionalEnum(input, "format", AUDIO_FORMATS)
  const language = optionalText(input, "language", 16)
  const timestamps = optionalEnum(input, "timestamps", TIMESTAMPS)
  const diarize = optionalBool(input, "diarize")
  const request = {
    model,
    ...(audioUrl === undefined ? {} : { audio_url: audioUrl }),
    ...(audio === undefined ? {} : { audio_base64: audio }),
    ...(format === undefined ? {} : { format }),
    ...(language === undefined ? {} : { language }),
    ...(timestamps === undefined ? {} : { timestamps }),
    ...(diarize === undefined ? {} : { diarize }),
  }
  checkBudget(request)
  return request
}

function describeTranscription(account: string, request: Readonly<Record<string, unknown>>): Disclosure {
  const model = String(request.model)
  const routing = mediaRouting(model)
  if (typeof request.audio_url === "string") {
    const spend_bound: SpendBound = {
      calls: 1,
      unit: "requests",
      max: 1,
      detail: "one transcription of a remote audio URL; length unknown",
    }
    return disclosureOf(account, "transcribe-audio", model, request as Record<string, unknown>, routing, ["audio_url"], spend_bound)
  }
  const audio = String(request.audio_base64)
  const decodedBytes = Math.floor((audio.length * 3) / 4)
  const spend_bound: SpendBound = {
    calls: 1,
    unit: "audio_bytes",
    max: decodedBytes,
    detail: `one transcription of ${audio.length} base64 audio characters (at most ${decodedBytes} decoded bytes)`,
  }
  return disclosureOf(account, "transcribe-audio", model, request as Record<string, unknown>, routing, ["audio_base64"], spend_bound)
}

function transcriptionPlan(account: string, input: Readonly<Record<string, unknown>>): PlanAnswer {
  const request = transcriptionRequest(input)
  const disclosure = describeTranscription(account, request)
  const model = String(request.model)
  return planAnswer(
    "commit_transcription",
    { account, model, trust: TRUST, ...disclosure },
    changeLines(disclosure.target, disclosure, disclosure.spend_bound),
    costLine(disclosure.spend_bound, disclosure.routing),
    reachesOf(account, disclosure.routing),
  )
}

// ── The four pairs ──────────────────────────────────────────────────────

/** One pair's shapes: the tool it commits through, the action it is, its input, check and disclosure. */
interface MediaPair {
  readonly tool: string
  readonly action: string
  readonly input: JsonSchema
  readonly check: (input: Readonly<Record<string, unknown>>) => Record<string, unknown>
  readonly describe: (account: string, request: Readonly<Record<string, unknown>>) => Disclosure
  readonly plan: (account: string, input: Readonly<Record<string, unknown>>) => PlanAnswer
  readonly readsText?: boolean
}

const PAIRS: Readonly<Record<string, MediaPair>> = {
  image: { tool: "generate-image", action: "openrouter.image", input: IMAGE_INPUT, check: imageRequest, describe: describeImage, plan: imagePlan },
  speech: { tool: "generate-speech", action: "openrouter.speech", input: SPEECH_INPUT, check: speechRequest, describe: describeSpeech, plan: speechPlan },
  video: { tool: "generate-video", action: "openrouter.video", input: VIDEO_INPUT, check: videoRequest, describe: describeVideo, plan: videoPlan },
  transcription: {
    tool: "transcribe-audio",
    action: "openrouter.transcription",
    input: TRANSCRIPTION_INPUT,
    check: transcriptionRequest,
    describe: describeTranscription,
    plan: transcriptionPlan,
    readsText: true,
  },
}

/** The output one commit answers: the vendor's own reported fields, and the transcript's text where it has one. */
async function commitMedia(runtime: HandlerRuntime, call: MethodCall, pair: MediaPair, plan: ReturnType<typeof plannedPlan>): Promise<Record<string, unknown>> {
  // The commit re-runs the preview's own checks on the plan's values, and enforces the same target, payload, routing
  // and hard request bound before sending anything.
  const request = enforcePlan(pair.check, (checked) => pair.describe(call.account, checked), plan, plan.method)
  const answer = await runBilled(runtime, call, pair.tool, request)
  const usage = usageOf(answer, pair.tool, call.account)
  const found = reported(String(request.model), call.account, answer)
  const rawText = answerText(answer)
  const text =
    pair.readsText === true
      ? rawText
      : rawText !== undefined && !(found.hasMedia && rawText.trim().startsWith("{"))
        ? rawText
        : undefined
  await nudge(call, runtime.manifest, pair.action, pair.tool)
  return {
    account: call.account,
    output: { ...found.fields, ...(text === undefined ? {} : { text }), ...(usage === undefined ? {} : { usage }) },
    trust: TRUST,
  }
}

/** Every media preview and commit, by method, with the shared runtime. */
export function mediaHandlers(runtime: HandlerRuntime): Record<string, MethodHandler> {
  const handlers: Record<string, MethodHandler> = {}
  const previews: Readonly<Record<string, string>> = {
    plan_image: "commit_image",
    plan_speech: "commit_speech",
    plan_video: "commit_video",
    plan_transcription: "commit_transcription",
  }
  const commits: Readonly<Record<string, string>> = {
    commit_image: "image",
    commit_speech: "speech",
    commit_video: "video",
    commit_transcription: "transcription",
  }
  const what: Readonly<Record<string, string>> = {
    image: "image",
    speech: "speech audio",
    video: "video job",
    transcription: "transcription",
  }
  for (const [planMethod, commitMethod] of Object.entries(previews)) {
    const kind = commits[commitMethod] ?? ""
    const pair = PAIRS[kind]
    if (pair === undefined) throw new Error(`the ${planMethod} pair names no vendor tool`)
    handlers[planMethod] = {
      description:
        `Preview one ${what[kind] ?? kind} call: the exact request, target, private payload fields, routing, hard request bound and unresolved price status, ` +
        `and the planId ${commitMethod} takes. It calls OpenRouter not at all, and it changes nothing.`,
      input: pair.input,
      output: planSchema(previewOutput(MEDIA_OUTPUT)),
      async run(input, call) {
        return pair.plan(call.account, input)
      },
    }
    handlers[commitMethod] = {
      description:
        `Commit a ${planMethod}: re-check the request and bound, run OpenRouter's ${pair.tool} once after confirmation and report measured usage or an uncertain outcome. ` +
        `It takes only the planId ${planMethod} answered.`,
      input: COMMIT_INPUT,
      output: commitSchema(MEDIA_OUTPUT),
      async run(_input, call) {
        return commitMedia(runtime, call, pair, plannedPlan(call, commitMethod))
      },
    }
  }
  return handlers
}
