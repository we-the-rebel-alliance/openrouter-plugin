/**
 * The seven preview-then-commit spend actions, and the credits snapshot they refresh.
 *
 * A preview writes nothing and calls neither OpenRouter nor its MCP server: the test proves the fake vendor was never
 * asked, then reads the preview's own output, changes, cost and vendor request. A commit carries only the plan the
 * preview answered, so every commit here is the plan `register` would hand it, and the test asserts the exact vendor tool
 * input the fake's boundary recorded. A plan for another action, for another account, or a repeated commit never reaches
 * the vendor.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { RegisterError, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../../src/manifest.ts"
import { callFor, commit, run, runtimeFor, type TestRuntime } from "../support/handlers.ts"

/**
 * The contract code and message a handler refuses with. The register maps a `RegisterError`'s refusal and any error
 * carrying its own `code`, so both shapes are read here.
 */
async function refusalOf(action: () => Promise<unknown>): Promise<{ readonly code: string; readonly message: string }> {
  try {
    await action()
  } catch (error) {
    if (error instanceof RegisterError) return { code: error.refusal.code, message: error.message }
    const carried = error as { readonly code?: unknown }
    assert.equal(typeof carried.code, "string", String(error))
    return { code: carried.code as string, message: error instanceof Error ? error.message : String(error) }
  }
  throw new Error("expected a refusal")
}

/** One preview as this plugin answers it, before the register renames it. */
interface Preview {
  readonly method: string
  readonly output: Record<string, unknown>
  readonly account: string
  readonly changes: readonly string[]
  readonly cost: string
  readonly trust: string
  readonly request: Record<string, unknown>
}

/** A runtime whose fake vendor answers each tool, and whose status server is connected. */
function fresh(): TestRuntime {
  return runtimeFor()
}

/** Preview one action with an input, as a person's own call. */
const preview = async (runtime: TestRuntime, method: string, input: Record<string, unknown>, account = "work"): Promise<Preview> =>
  (await run(runtime, method, input, account)) as Preview

// ── Every action's preview ─────────────────────────────────────────────

/** The one preview input each action is exercised with. */
const SAMPLES: Readonly<Record<string, Record<string, unknown>>> = {
  plan_image: { model: "openai/gpt-5-mini", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9", resolution: "1K", reference_image_urls: ["https://example.com/ref.png"] },
  plan_speech: { model: "mistralai/voxtral-mini-tts-2603", input: "The build is green.", voice: "eleven-alloy", instructions: "whisper", response_format: "mp3", speed: 1.1 },
  plan_video: { model: "google/veo-3", prompt: "A harbour at dawn.", duration: 8, aspect_ratio: "16:9", generate_audio: true, seed: 7 },
  plan_transcription: { model: "openai/whisper-large-v3", audio_url: "https://example.com/clip.mp3", language: "en", timestamps: "segment", diarize: true },
  plan_message: { model: "openai/gpt-5-mini", message: "Summarise the note.", system: "You are terse.", reasoning_effort: "low", max_tokens: 512 },
  plan_batch: {
    endpoint: "/v1/chat/completions",
    model: "openai/gpt-5-mini",
    requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }] } }],
    provider_only: ["fireworks"],
  },
  plan_decision: {
    model: "typesafe/jev-1.13",
    state: { text: "The build is green." },
    questions: {
      ship: { type: "noul", instructions: "Should this ship?", criteria: { true: "Green", false: "Not green" } },
      grade: { type: "score", instructions: "How good is it?", criteria: ["poor", "fine", "great"] },
    },
  },
}

/** One action's sample input, or a failure naming the action when the table above misses it. */
function sample(method: string): Record<string, unknown> {
  const found = SAMPLES[method]
  if (found === undefined) throw new Error(`no sample input for ${method}`)
  return found
}

/** The exact vendor input each action's commit sends, by the vendor's own parameter names. */
const EXPECTED: Readonly<Record<string, { readonly tool: string; readonly input: Record<string, unknown> }>> = {
  plan_image: {
    tool: "generate-image",
    input: { model: "openai/gpt-5-mini", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9", resolution: "1K", reference_image_urls: ["https://example.com/ref.png"] },
  },
  plan_speech: {
    tool: "generate-speech",
    input: { model: "mistralai/voxtral-mini-tts-2603", input: "The build is green.", voice: "eleven-alloy", instructions: "whisper", response_format: "mp3", speed: 1.1 },
  },
  plan_video: {
    tool: "generate-video",
    input: { model: "google/veo-3", prompt: "A harbour at dawn.", duration: 8, aspect_ratio: "16:9", generate_audio: true, seed: 7 },
  },
  plan_transcription: {
    tool: "transcribe-audio",
    input: { model: "openai/whisper-large-v3", audio_url: "https://example.com/clip.mp3", language: "en", timestamps: "segment", diarize: true },
  },
  plan_message: {
    tool: "send-message",
    input: { model: "openai/gpt-5-mini", message: "Summarise the note.", system: "You are terse.", reasoning_effort: "low", max_tokens: 512 },
  },
  plan_batch: {
    tool: "send-batch",
    input: {
      endpoint: "/v1/chat/completions",
      model: "openai/gpt-5-mini",
      requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }] } }],
      provider_only: ["fireworks"],
    },
  },
  plan_decision: {
    tool: "send-decision",
    input: {
      model: "typesafe/jev-1.13",
      state: { text: "The build is green." },
      questions: {
        ship: { type: "noul", instructions: "Should this ship?", criteria: { true: "Green", false: "Not green" } },
        grade: { type: "score", instructions: "How good is it?", criteria: ["poor", "fine", "great"] },
      },
    },
  },
}

test("every declared action names one preview and one commit, and its effect spends", () => {
  assert.deepEqual(
    manifest.actions.map((action) => [action.id, action.effect, action.preview, action.commit]),
    [
      ["openrouter.image", "spend", "plan_image", "commit_image"],
      ["openrouter.speech", "spend", "plan_speech", "commit_speech"],
      ["openrouter.video", "spend", "plan_video", "commit_video"],
      ["openrouter.transcription", "spend", "plan_transcription", "commit_transcription"],
      ["openrouter.message", "spend", "plan_message", "commit_message"],
      ["openrouter.batch", "spend", "plan_batch", "commit_batch"],
      ["openrouter.decision", "spend", "plan_decision", "commit_decision"],
    ],
  )
  for (const action of manifest.actions) {
    assert.deepEqual(action.appliesTo, { sources: ["openrouter.credits"] }, action.id)
    assert.equal(manifest.methods[action.preview]?.plans, true, action.preview)
    assert.equal(manifest.methods[action.preview]?.class, "read", action.preview)
    assert.equal(manifest.methods[action.commit]?.commits, action.preview, action.commit)
    assert.equal(manifest.methods[action.commit]?.accounts, "none", action.commit)
    assert.notEqual(manifest.methods[action.commit]?.class, "read", action.commit)
  }
})

test("every preview answers its changes, cost and vendor request, and never calls the vendor", async () => {
  for (const [method, input] of Object.entries(SAMPLES)) {
    const runtime = fresh()
    const planned = await preview(runtime, method, input)
    const expected = EXPECTED[method]
    assert.ok(expected !== undefined, method)
    assert.deepEqual(runtime.fake.calls, [], `${method} must not call the vendor`)
    assert.equal(planned.method, `commit_${method.slice("plan_".length)}`, method)
    assert.equal(planned.account, "work")
    assert.equal(planned.trust, "untrusted")
    assert.deepEqual(planned.request, expected.input, `${method}'s vendor request`)
    assert.ok(planned.changes.length >= 1 && planned.changes.length <= 20, method)
    for (const line of planned.changes) assert.ok(line.length >= 1 && line.length <= 500, `${method}: ${line.length} characters`)
    assert.match(planned.cost, /bills this account's OpenRouter credit/, method)
    assert.match(planned.cost, /sets no cap/, method)
    assert.deepEqual(planned.output, { account: "work", model: expected.input.model, trust: "untrusted" })
  }
})

test("every commit sends exactly the vendor input its preview kept, once", async () => {
  for (const [method, input] of Object.entries(SAMPLES)) {
    const runtime = fresh()
    const expected = EXPECTED[method]
    assert.ok(expected !== undefined, method)
    runtime.fake.answers.set(expected.tool, { output: { data: { id: "gen-fixture-1", generation_id: "gen-fixture-1" } } })
    const commitMethod = manifest.actions.find((action) => action.preview === method)?.commit
    assert.ok(commitMethod !== undefined, method)
    const answer = (await commit(runtime, method, commitMethod, input)) as Record<string, unknown>
    assert.equal(runtime.fake.calls.length, 1, `${method} must call the vendor once`)
    const call = runtime.fake.calls[0]
    assert.equal(call?.account, "work")
    assert.equal(call?.tool, expected.tool)
    assert.deepEqual(call?.input, expected.input)
    assert.equal(answer["account"], "work")
    assert.equal(answer["trust"], "untrusted")
    const output = answer["output"] as Record<string, unknown>
    assert.equal(output["account"], "work")
    assert.equal(output["model"], expected.input["model"])
    assert.equal(output["id"], "gen-fixture-1")
  }
})

test("a transcription commit answers the transcript text, and a message commit the answer's text", async () => {
  const stt = fresh()
  stt.fake.answers.set("transcribe-audio", { content: [{ type: "text", text: JSON.stringify({ data: { text: "A short transcript.", id: "gen-stt-1" } }) }] })
  const transcribed = (await commit(stt, "plan_transcription", "commit_transcription", sample("plan_transcription"))) as Record<string, unknown>
  assert.equal((transcribed["output"] as Record<string, unknown>)["text"], "A short transcript.")

  const chat = fresh()
  chat.fake.answers.set("send-message", { output: "The release is fine." })
  const replied = (await commit(chat, "plan_message", "commit_message", sample("plan_message"))) as Record<string, unknown>
  assert.equal((replied["output"] as Record<string, unknown>)["text"], "The release is fine.")
})

test("a commit records the plan's account, never another's, and a plan made for one alias is refused by the other", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_image", sample("plan_image"), "work")
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_image
  assert.ok(handler !== undefined)
  const refusal = await refusalOf(() => handler.run({ planId: "plan_cross_1" }, { ...callFor("personal"), plan: planned }))
  assert.equal(refusal.code, "PLAN_INVALID")
  assert.match(refusal.message, /was made for work, not personal/)
  assert.equal(runtime.fake.calls.length, 0, "a cross-account plan never reaches the vendor")
})

test("a commit refuses a plan another action answered", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_image", sample("plan_image"))
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_speech
  assert.ok(handler !== undefined)
  const refusal = await refusalOf(() => handler.run({ planId: "plan_wrong_1" }, { ...callFor("work"), plan: planned }))
  assert.equal(refusal.code, "PLAN_INVALID")
  assert.equal(runtime.fake.calls.length, 0)
})

test("a commit refuses a plan whose vendor values no longer pass the schema", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_image", sample("plan_image"))
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_image
  assert.ok(handler !== undefined)
  const mutated = { ...planned, request: { ...planned.request, aspect_ratio: "28:9" } }
  const refusal = await refusalOf(() => handler.run({ planId: "plan_mutated_1" }, { ...callFor("work"), plan: mutated }))
  assert.equal(refusal.code, "PLAN_INVALID")
  assert.match(refusal.message, /not the one commit_image's preview answered/)
  assert.equal(runtime.fake.calls.length, 0)
})

test("a commit with no plan, or a plan naming another commit, is refused before the vendor is asked", async () => {
  const runtime = fresh()
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_image
  assert.ok(handler !== undefined)
  for (const plan of [undefined, {}, { method: "commit_speech", output: { account: "work" } }, { method: "commit_image", output: { account: "work" } }]) {
    const call: MethodCall = { ...callFor("work"), ...(plan === undefined ? {} : { plan }) }
    const refusal = await refusalOf(() => handler.run({ planId: "plan_none_1" }, call))
    assert.equal(refusal.code, "PLAN_INVALID")
  }
  assert.equal(runtime.fake.calls.length, 0)
})

// ── Strict input validation, in the preview and again in the commit ────

test("the image preview refuses a value outside the vendor's schema", async () => {
  const runtime = fresh()
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ model: "openai/gpt-5-mini" }, /prompt is not text/],
    [{ model: "openai/gpt-5-mini", prompt: "   " }, /prompt is empty/],
    [{ model: "openai/gpt-5-mini", prompt: "A scene.", aspect_ratio: "28:9" }, /aspect_ratio is "28:9"/],
    [{ model: "openai/gpt-5-mini", prompt: "A scene.", resolution: "8K" }, /resolution is "8K"/],
    [{ model: "openai/gpt-5-mini", prompt: "A scene.", reference_image_urls: ["ftp://example.com/a.png"] }, /reference_image_urls value is not an https or data URL/],
    [{ model: "not a model", prompt: "A scene." }, /not a model slug/],
    [{ model: "openai/gpt-5-mini", prompt: "A scene.", size: "1024x1024" }, /size, which this action does not take/],
    [{ model: "openai/gpt-5-mini", prompt: `A${"x".repeat(8_000)}` }, /over 8000/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_image", input))
    assert.equal(refusal.code, "INPUT_INVALID", JSON.stringify(input).slice(0, 60))
    assert.match(refusal.message, message)
  }
  assert.equal(runtime.fake.calls.length, 0)
})

test("the video preview refuses a request that sets both resolution and size", async () => {
  const runtime = fresh()
  const refusal = await refusalOf(() => preview(runtime, "plan_video", { model: "google/veo-3", resolution: "1080p", size: "1920x1080" }))
  assert.equal(refusal.code, "INPUT_INVALID")
  assert.match(refusal.message, /both resolution and size/)
})

test("the transcription preview refuses no audio, both audio fields, and bytes without a format", async () => {
  const runtime = fresh()
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ model: "openai/whisper-large-v3" }, /carries no audio/],
    [{ model: "openai/whisper-large-v3", audio_url: "https://example.com/a.mp3", audio_base64: "AAAA" }, /both audio_url and audio_base64/],
    [{ model: "openai/whisper-large-v3", audio_base64: "AAAA" }, /without format/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_transcription", input))
    assert.equal(refusal.code, "INPUT_INVALID")
    assert.match(refusal.message, message)
  }
})

test("the batch preview refuses an empty request list, a duplicate custom id, and a foreign endpoint", async () => {
  const runtime = fresh()
  const base = { endpoint: "/v1/chat/completions", model: "openai/gpt-5-mini" }
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ ...base, requests: [] }, /at least one request/],
    [{ ...base, requests: [{ custom_id: "r", body: {} }, { custom_id: "r", body: {} }] }, /two requests use the custom id r/],
    [{ ...base, endpoint: "/v2/whatever", requests: [{ custom_id: "r", body: {} }] }, /endpoint is "\/v2\/whatever"/],
    [{ ...base, requests: [{ custom_id: "r", body: "not an object" }] }, /carries no body object/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_batch", input))
    assert.equal(refusal.code, "INPUT_INVALID")
    assert.match(refusal.message, message)
  }
})

test("the decision preview refuses an unknown question kind, a missing criterion and a box with criteria", async () => {
  const runtime = fresh()
  const base = { model: "typesafe/jev-1.13", state: "The build is green." }
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ ...base, questions: {} }, /map is empty/],
    [{ ...base, questions: { a: { type: "guess", instructions: "?" } } }, /questions.a.type is "guess"/],
    [{ ...base, questions: { a: { type: "choice", instructions: "Pick" } } }, /carries no criteria/],
    [{ ...base, questions: { a: { type: "box", instructions: "Locate it", criteria: { x: "y" } } } }, /box question a carries criteria/],
    [{ ...base, questions: { a: { type: "noul", instructions: "Yes?", criteria: { true: "yes" } } } }, /criteria.false is not text/],
    [{ ...base, questions: { a: { type: "noul", instructions: "Yes?", criteria: { true: "y", false: "n" }, extra: 1 } } }, /extra, which this action does not take/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_decision", input))
    assert.equal(refusal.code, "INPUT_INVALID")
    assert.match(refusal.message, message)
  }
})

test("the message preview refuses a malformed provider routing and an unknown reasoning effort", async () => {
  const runtime = fresh()
  const base = { model: "openai/gpt-5-mini", message: "Hello" }
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ ...base, provider: { order: ["fireworks"], unknown: true } }, /unknown, which this action does not take/],
    [{ ...base, provider: { sort: "cheapest" } }, /sort is "cheapest"/],
    [{ ...base, provider: "fireworks" }, /provider is not an object/],
    [{ ...base, reasoning_effort: "extreme" }, /reasoning_effort is "extreme"/],
    [{ ...base, max_tokens: 0 }, /max_tokens is 0/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_message", input))
    assert.equal(refusal.code, "INPUT_INVALID")
    assert.match(refusal.message, message)
  }
})

test("a preview's request over the plan's budget is refused rather than stored", async () => {
  const runtime = fresh()
  const refusal = await refusalOf(() =>
    preview(runtime, "plan_batch", {
      endpoint: "/v1/chat/completions",
      model: "openai/gpt-5-mini",
      requests: Array.from({ length: 40 }, (_, at) => ({ custom_id: `r${at}`, body: { messages: [{ role: "user", content: "x".repeat(2_000) }] } })),
    }),
  )
  assert.equal(refusal.code, "INPUT_INVALID")
  assert.match(refusal.message, /one plan holds/)
  assert.equal(runtime.fake.calls.length, 0)
})

// ── Changes are honest, bounded and single-line ────────────────────────

test("every change line is one line of at most 500 characters, even for a very long input", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_message", {
    model: "openai/gpt-5-mini",
    message: "x".repeat(20_000),
    system: "y".repeat(8_000),
  })
  assert.ok(planned.changes.length > 0)
  for (const line of planned.changes) {
    assert.ok(line.length <= 500, `${line.length} characters`)
    assert.equal(/[\r\n]/.test(line), false, "a change line is one line")
  }
  assert.match(planned.changes[0] ?? "", /20000-character message/, "a long value is described by length, never echoed")
})

// ── The credits snapshot ───────────────────────────────────────────────

test("the credits source answers the remaining balance as a metric snapshot, and reads no credential", async () => {
  const runtime = fresh()
  runtime.fake.answers.set("get-credits", { output: { data: { total_credits: 20, total_usage: 7.5 } } })
  const answer = (await run(runtime, "credits", { source: "credits" }, "work")) as {
    account: string
    data: { label: string; value: number; unit: string; delta: { value: number; direction: string } }
    asOf: string
    trust: string
  }
  assert.equal(answer.account, "work")
  assert.equal(answer.data.label, "Credit remaining")
  assert.equal(answer.data.value, 12.5)
  assert.equal(answer.data.unit, "USD")
  assert.deepEqual(answer.data.delta, { value: 7.5, direction: "down" })
  assert.ok(Number.isFinite(Date.parse(answer.asOf)))
  assert.equal(answer.trust, "untrusted")
  assert.deepEqual(runtime.fake.calls.map((call) => call.tool), ["get-credits"])
})

test("the credits source never answers a negative remainder, and refuses a read that names no balance", async () => {
  const negative = fresh()
  negative.fake.answers.set("get-credits", { output: { data: { total_credits: 5, total_usage: 9 } } })
  const answer = (await run(negative, "credits", { source: "credits" }, "work")) as { data: { value: number } }
  assert.equal(answer.data.value, 0)

  const empty = fresh()
  empty.fake.answers.set("get-credits", { output: { data: {} } })
  const refusal = await refusalOf(() => run(empty, "credits", { source: "credits" }, "work"))
  assert.equal(refusal.code, "UNAVAILABLE")
  assert.match(refusal.message, /answered no balance/)
})

test("the credits source is free, and its manifest names the one tool its read asserts", () => {
  const source = manifest.sources.find((entry) => entry.id === "openrouter.credits")
  assert.ok(source !== undefined)
  assert.equal(source.cost.class, "free")
  assert.deepEqual(source.operations, ["get-credits"])
  assert.equal(manifest.methods.credits?.operations?.[0], "get-credits")
})

// ── The bus event ──────────────────────────────────────────────────────

test("a commit emits changed for the credits source its action applies to", async () => {
  const runtime = fresh()
  const sent: { readonly event: string; readonly data: Record<string, unknown> }[] = []
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_image
  assert.ok(handler !== undefined)
  const planned = await preview(runtime, "plan_image", sample("plan_image"))
  const bus = {
    name: "openrouter",
    emit: async (event: string, data: Record<string, unknown>) => {
      sent.push({ event, data })
      return { ok: true as const }
    },
  }
  await handler.run({ planId: "plan_bus_1" }, { ...callFor("work"), plan: planned, bus })
  assert.deepEqual(sent.map((item) => [item.event, item.data.capability, item.data.account]), [["changed", "openrouter.credits", "work"]])
})

// ── The real register, a signed grant and act() ───────────────────────

/** The fake vendor answer each action's commit reads, so a real commit answers a full output. */
const VENDOR_ANSWERS: Readonly<Record<string, Record<string, unknown>>> = {
  "generate-image": { data: { id: "gen-img-act-1", generation_id: "gen-img-act-1" } },
  "generate-speech": { data: { id: "gen-audio-act-1", generation_id: "gen-audio-act-1" } },
  "generate-video": { data: { job_id: "gen-vid-act-1", status: "pending" } },
  "transcribe-audio": { data: { id: "gen-stt-act-1", text: "A short transcript." } },
  "send-message": { data: { id: "gen-chat-act-1", generation_id: "gen-chat-act-1" } },
  "send-batch": { data: { id: "batch-act-1", status: "validating" } },
  "send-decision": { data: { id: "gen-decision-act-1", answers: { ship: { answer: true } } } },
}

/** One action's fixture: its act id, its commit capability, and the vendor tool it runs. */
interface ActCase {
  readonly id: string
  readonly preview: string
  readonly commit: string
  readonly tool: string
}

/** The seven acts, in the manifest's order, with the vendor tool each commits through. */
const ACTS: readonly ActCase[] = manifest.actions.map((action) => ({
  id: action.id,
  preview: action.preview,
  commit: action.commit,
  tool: String(EXPECTED[action.preview]?.tool ?? ""),
}))

/**
 * A real `register`, a signed grant and `act()`, for all seven actions.
 *
 * `register` checks a commit's answer against the action's own output schema after the handler returns, so this is the
 * one test that proves the `trust: "untrusted"` mark inside `output`. It also proves the whole grant path: a signed
 * preview, a signed commit bound to the `planId`, a second commit refused as replayed, and a grant for another account
 * refused as `ACCOUNT_MISMATCH`.
 */
test("every action previews and commits through the real register, a signed grant and act()", async () => {
  const { act } = await import("@we-the-rebel-alliance/plugin-contract/act")
  const { signGrant } = await import("@we-the-rebel-alliance/plugin-contract/grant")
  const { generateKeyPairSync } = await import("node:crypto")
  const { registered, grantStore } = await import("../support/register.ts")
  const { packageName } = await import("../../src/manifest.ts")

  const keys = generateKeyPairSync("ed25519")
  const publicKey = keys.publicKey.export({ type: "spki", format: "pem" })
  const now = 1_800_000_000
  const store = grantStore()
  const runtime = fresh()
  const plugin = await registered(runtime, {
    grant: { keys: { keys: { host_test: publicKey } }, audience: packageName, store: store.store, now: () => now },
  })
  const consumer = "consumer:fixture"
  const host = {
    async openSession() {
      return { sessionID: "ses_act", close: async () => undefined }
    },
    async status() {
      return { accounts: [{ alias: "work" }, { alias: "personal" }] }
    },
    async call(request: {
      readonly method: string
      readonly sessionID: string
      readonly input: Readonly<Record<string, unknown>>
      readonly grant?: string
      readonly consumer?: string
    }) {
      return plugin.call(request.method, request.input, {
        sessionID: request.sessionID,
        ...(request.grant === undefined ? {} : { grant: request.grant }),
        ...(request.consumer === undefined ? {} : { consumer: request.consumer }),
      })
    },
  }
  /** A signed grant for one act, its commit capability and its exact input. */
  const signed = (entry: ActCase, input: unknown, overrides: Record<string, unknown> = {}) =>
    signGrant({
      key: keys.privateKey,
      kid: "host_test",
      audience: packageName,
      consumer,
      capability: `${manifest.plugin.name}.${entry.commit}`,
      account: "work",
      act: entry.id,
      manifest: plugin.installed.hash,
      cfm: true,
      input,
      iat: now - 5,
      exp: now + 55,
      jti: `jti_${entry.commit}_${store.used.size}`,
      ...overrides,
    } as Parameters<typeof signGrant>[0])

  try {
    for (const entry of ACTS) {
      const grant = { consumer, action: entry.id, account: "work", manifestHash: plugin.installed.hash }
      runtime.fake.answers.set(entry.tool, { output: VENDOR_ANSWERS[entry.tool] ?? {} })
      const before = runtime.fake.calls.length

      const previewed = await act(host, {
        installed: plugin.installed,
        action: entry.id,
        grant,
        consumer,
        phase: "preview",
        input: { ...sample(entry.preview) },
      })
      assert.equal(previewed.ok, true, `${entry.id} preview: ${JSON.stringify(previewed)}`)
      if (!previewed.ok || previewed.phase !== "preview") return
      assert.equal(previewed.preview.method, entry.commit, entry.id)
      assert.equal(previewed.preview.trust, "untrusted", entry.id)
      assert.deepEqual(previewed.preview.output, { account: "work", model: sample(entry.preview).model, trust: "untrusted" }, entry.id)
      assert.equal(runtime.fake.calls.length, before, `${entry.id} preview must not call the vendor`)

      const planId = previewed.preview.planId
      const token = signed(entry, { planId })
      const committed = await act(host, {
        installed: plugin.installed,
        action: entry.id,
        grant,
        consumer,
        phase: "commit",
        planId,
        grantToken: token,
      })
      assert.equal(committed.ok, true, `${entry.id} commit: ${JSON.stringify(committed)}`)
      if (!committed.ok || committed.phase !== "commit") return
      assert.equal(committed.phase, "commit")
      const output = committed.result.output as Record<string, unknown>
      assert.equal(committed.result.trust, "untrusted", entry.id)
      assert.equal(output.trust, "untrusted", `${entry.id}'s output carries its own untrusted mark`)
      assert.equal(output.account, "work", entry.id)
      assert.equal(output.model, sample(entry.preview).model, entry.id)
      assert.equal(runtime.fake.calls.length, before + 1, `${entry.id} commit runs the vendor once`)
      assert.equal(runtime.fake.calls.at(-1)?.tool, entry.tool, entry.id)

      const replayed = await act(host, {
        installed: plugin.installed,
        action: entry.id,
        grant,
        consumer,
        phase: "commit",
        planId,
        grantToken: token,
      })
      assert.equal(replayed.ok, false, `${entry.id} must refuse a replayed grant`)
      if (replayed.ok) return
      assert.equal(replayed.failure.code, "GRANT_INVALID", entry.id)
      assert.match(replayed.failure.message, /already been used/, entry.id)
      assert.equal(runtime.fake.calls.length, before + 1, `${entry.id} replay never reaches the vendor`)
    }

    // A grant for another account is refused as ACCOUNT_MISMATCH, because the plan names the account it was made for.
    const entry = ACTS[0] as ActCase
    assert.ok(entry !== undefined)
    const previewed = await act(host, {
      installed: plugin.installed,
      action: entry.id,
      grant: { consumer, action: entry.id, account: "work", manifestHash: plugin.installed.hash },
      consumer,
      phase: "preview",
      input: { ...sample(entry.preview) },
    })
    assert.equal(previewed.ok, true)
    if (!previewed.ok || previewed.phase !== "preview") return
    const foreign = signed(entry, { planId: previewed.preview.planId }, { account: "personal" })
    const mismatch = await act(host, {
      installed: plugin.installed,
      action: entry.id,
      grant: { consumer, action: entry.id, account: "personal", manifestHash: plugin.installed.hash },
      consumer,
      phase: "commit",
      planId: previewed.preview.planId,
      grantToken: foreign,
    })
    assert.equal(mismatch.ok, false)
    if (mismatch.ok) return
    assert.equal(mismatch.failure.code, "ACCOUNT_MISMATCH")
  } finally {
    await plugin.dispose()
  }
})

// ── Multi-line prose, and the control characters it still refuses ─────

test("a multi-line prompt, message and system prompt pass, with CRLF normalised to LF", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_image", {
    model: "openai/gpt-5-mini",
    prompt: "A lighthouse at dusk.\n\tWatercolour, wide.\r\nNo people.",
  })
  assert.equal(planned.request["prompt"], "A lighthouse at dusk.\n\tWatercolour, wide.\nNo people.")

  const speech = await preview(runtime, "plan_speech", {
    model: "mistralai/voxtral-mini-tts-2603",
    input: "Line one.\nLine two.",
    instructions: "Slow.\nQuiet.",
  })
  assert.equal(speech.request["input"], "Line one.\nLine two.")
  assert.equal(speech.request["instructions"], "Slow.\nQuiet.")

  const message = await preview(runtime, "plan_message", {
    model: "openai/gpt-5-mini",
    message: "Summarise this:\n1. one\n2. two",
    system: "You are terse.\nAnswer in one line.",
  })
  assert.equal(message.request["message"], "Summarise this:\n1. one\n2. two")
  assert.equal(message.request["system"], "You are terse.\nAnswer in one line.")

  const decision = await preview(runtime, "plan_decision", {
    model: "typesafe/jev-1.13",
    state: "The build is green.\nThe tests pass.",
    questions: { release: { type: "noul", instructions: "Ship today?\nAny doubt counts as no." } },
  })
  assert.equal(decision.request["state"], "The build is green.\nThe tests pass.")
  assert.equal(runtime.fake.calls.length, 0)
})

test("a NUL or an escape in a prompt or a message is still refused, and a single-line field stays single-line", async () => {
  const runtime = fresh()
  const cases: readonly [string, Record<string, unknown>, RegExp][] = [
    ["plan_image", { model: "openai/gpt-5-mini", prompt: "A scene.\u0000" }, /prompt holds a control character/],
    ["plan_image", { model: "openai/gpt-5-mini", prompt: "A scene.\u001b[31m" }, /prompt holds a control character/],
    ["plan_speech", { model: "mistralai/voxtral-mini-tts-2603", input: "Speak.\u0000" }, /input holds a control character/],
    ["plan_message", { model: "openai/gpt-5-mini", message: "Hello\u001b" }, /message holds a control character/],
    ["plan_message", { model: "openai/gpt-5-mini", message: "Hello", system: "Be terse.\u0007" }, /system holds a control character/],
    ["plan_decision", { model: "typesafe/jev-1.13", state: "Green.\u0000", questions: { a: { type: "noul", instructions: "Yes?" } } }, /state holds a control character/],
    ["plan_decision", { model: "typesafe/jev-1.13", state: "Green.", questions: { a: { type: "noul", instructions: "Yes?\nNo?\u001b" } } }, /instructions holds a control character/],
    ["plan_image", { model: "openai/gpt-5-mini\nsecond", prompt: "A scene." }, /model holds a control character/],
  ]
  for (const [method, input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, method, input))
    assert.equal(refusal.code, "INPUT_INVALID", `${method}: ${JSON.stringify(input).slice(0, 60)}`)
    assert.match(refusal.message, message)
  }
  assert.equal(runtime.fake.calls.length, 0)
})

test("a noul question may omit its criteria, as the vendor's own schema says", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_decision", {
    model: "typesafe/jev-1.13",
    state: "The build is green.",
    questions: { release: { type: "noul", instructions: "Should this ship today?" } },
  })
  assert.deepEqual(planned.request["questions"], { release: { type: "noul", instructions: "Should this ship today?" } })

  for (const kind of ["choice", "score"]) {
    const refusal = await refusalOf(() =>
      preview(runtime, "plan_decision", {
        model: "typesafe/jev-1.13",
        state: "The build is green.",
        questions: { pick: { type: kind, instructions: "Which?" } },
      }),
    )
    assert.equal(refusal.code, "INPUT_INVALID")
    assert.match(refusal.message, new RegExp(`the ${kind} question pick carries no criteria`))
  }
})

// ── A structured vendor answer ────────────────────────────────────────

test("a structured answer is read by its own fields: text, transcript and a decision's answers", async () => {
  const stt = fresh()
  stt.fake.answers.set("transcribe-audio", { output: { text: "A short fixture transcript.", id: "gen-stt-structured" } })
  const transcribed = (await commit(stt, "plan_transcription", "commit_transcription", sample("plan_transcription"))) as Record<string, unknown>
  assert.equal((transcribed["output"] as Record<string, unknown>)["text"], "A short fixture transcript.")

  const wrapped = fresh()
  wrapped.fake.answers.set("transcribe-audio", { output: { id: "gen-stt-wrapped", data: { transcript: "A wrapped transcript." } } })
  const nested = (await commit(wrapped, "plan_transcription", "commit_transcription", sample("plan_transcription"))) as Record<string, unknown>
  assert.equal((nested["output"] as Record<string, unknown>)["text"], "A wrapped transcript.")

  const decided = fresh()
  decided.fake.answers.set("send-decision", { output: { id: "gen-decision-structured", answers: { ship: { answer: true } } } })
  const decision = (await commit(decided, "plan_decision", "commit_decision", sample("plan_decision"))) as Record<string, unknown>
  assert.equal(
    (decision["output"] as Record<string, unknown>)["text"],
    JSON.stringify({ ship: { answer: true } }),
    "a decision's answers are serialised, never dropped",
  )
})

test("the recorded fixture keeps a transcript on transcription and answers on decision", async () => {
  const recorded = JSON.parse((await import("node:fs")).readFileSync(new URL("../../fixtures/conformance.json", import.meta.url), "utf8")) as {
    readonly actions: readonly { readonly id: string; readonly commit: { readonly answer: { readonly output: Record<string, unknown> } } }[]
  }
  const transcription = recorded.actions.find((item) => item.id === "openrouter.transcription")
  assert.equal(transcription?.commit.answer.output["text"], "A short fixture transcript.")
  const decision = recorded.actions.find((item) => item.id === "openrouter.decision")
  const answers = JSON.parse(String(decision?.commit.answer.output["text"])) as Record<string, unknown>
  assert.deepEqual(answers, { release: { answer: true } }, "the decision answer keeps its answers")
})

// ── A vendor figure that is very large ───────────────────────────────

test("a very large credit figure stays a finite metric, never Infinity or null", async () => {
  const runtime = fresh()
  runtime.fake.answers.set("get-credits", { output: { data: { total_credits: 1e300, total_usage: 1 } } })
  const answer = (await run(runtime, "credits", { source: "credits" }, "work")) as {
    data: { value: number; delta: { value: number } }
  }
  assert.equal(Number.isFinite(answer.data.value), true)
  assert.equal(answer.data.value > 0, true)
  assert.equal(Number.isFinite(answer.data.delta.value), true)
})

// ── The schema's own bound fits the plan's budget ─────────────────────

test("the largest schema-valid audio_base64 fits inside the plan's request budget", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_transcription", {
    model: "openai/whisper-large-v3",
    audio_base64: "A".repeat(44_000),
    format: "wav",
  })
  const bytes = Buffer.byteLength(JSON.stringify(planned.request), "utf8")
  assert.ok(bytes < 48_000, `the largest schema-valid request is ${bytes} bytes`)
  const refusal = await refusalOf(() =>
    preview(runtime, "plan_transcription", { model: "openai/whisper-large-v3", audio_base64: "A".repeat(44_001), format: "wav" }),
  )
  assert.equal(refusal.code, "INPUT_INVALID")
  assert.match(refusal.message, /over 44000/)
})
