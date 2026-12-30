/**
 * The seven bounded preview-then-commit spend actions, and the credits snapshot they refresh.
 *
 * A preview writes nothing and calls neither OpenRouter nor its MCP server: the test proves the fake vendor was never
 * asked, then reads the preview's own public output, target, private payload fields, routing, hard request bound,
 * changes and cost. A commit carries only the plan the preview answered, enforces the same request, target and bound,
 * and the test asserts the exact vendor tool input the fake's boundary recorded. A plan for another action, for another
 * account, a changed request or bound, or a repeated commit never reaches the vendor.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { createMcpActionAllowance, RegisterError, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../../src/manifest.ts"
import { callFor, commit, run, runtimeFor, type TestRuntime } from "../support/handlers.ts"
import { MCP_ROUTES } from "../../src/mcp-routes.ts"

interface GuardEvent {
  readonly sessionID: string
  readonly agent?: string | undefined
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: Record<string, unknown> | undefined
  readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string } | undefined
  effect: "allow" | "deny" | "ask"
  message?: string | undefined
}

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

/** One public preview answer, with its disclosure nested in output. */
interface Preview {
  readonly method: string
  readonly output: {
    readonly account: string
    readonly model: string
    readonly trust: string
    readonly target: Record<string, unknown>
    readonly request: Record<string, unknown>
    readonly private_payload: readonly string[]
    readonly routing: string
    readonly spend_bound: { readonly calls: number; readonly unit: string; readonly max: number; readonly detail: string }
    readonly price: { readonly status: string; readonly currency: string; readonly source: string; readonly detail: string }
    readonly cost_detail: string
  }
  readonly account: string
  readonly changes: readonly string[]
  readonly cost: { readonly kind: "unknown"; readonly unit: "calls" | "credits"; readonly limit?: number; readonly estimate?: number; readonly note?: string }
  readonly trust: string
  readonly reaches?: readonly { readonly id: string; readonly label?: string }[]
}

/** A runtime whose fake vendor answers each tool. */
function fresh(): TestRuntime {
  return runtimeFor()
}

/** Preview one action with an input, as a person's own call. */
const preview = async (runtime: TestRuntime, method: string, input: Record<string, unknown>, account = "work"): Promise<Preview> =>
  (await run(runtime, method, input, account)) as Preview

// ── Every action's preview ─────────────────────────────────────────────

const PLAN_DECISION = {
  model: "typesafe/jev-1.13",
  state: { text: "The build is green." },
  questions: {
    ship: { type: "noul", instructions: "Should this ship?", criteria: { true: "Green", false: "Not green" } },
    grade: { type: "score", instructions: "How good is it?", criteria: ["poor", "fine", "great"] },
  },
} as const

/** The one preview input each action is exercised with. */
const SAMPLES: Readonly<Record<string, Record<string, unknown>>> = {
  plan_image: { model: "openai/gpt-5-mini", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9", resolution: "1K", reference_image_urls: ["https://example.com/ref.png"] },
  plan_speech: { model: "mistralai/voxtral-mini-tts-2603", input: "The build is green.", voice: "eleven-alloy", instructions: "whisper", response_format: "mp3", speed: 1.1 },
  plan_video: { model: "google/veo-3", prompt: "A harbour at dawn.", duration: 8, aspect_ratio: "16:9", generate_audio: true, seed: 7 },
  plan_transcription: { model: "openai/whisper-large-v3", audio_base64: "QUJD", format: "wav", language: "en", timestamps: "segment", diarize: true },
  plan_message: { model: "openai/gpt-5-mini", message: "Summarise the note.", system: "You are terse.", reasoning_effort: "low", max_tokens: 512 },
  plan_batch: {
    endpoint: "/v1/chat/completions",
    model: "openai/gpt-5-mini",
    requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 128 } }],
    provider_only: ["fireworks"],
  },
  plan_decision: PLAN_DECISION as unknown as Record<string, unknown>,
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
    input: { model: "openai/whisper-large-v3", audio_base64: "QUJD", format: "wav", language: "en", timestamps: "segment", diarize: true },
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
      requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 128 } }],
      provider_only: ["fireworks"],
    },
  },
  plan_decision: { tool: "send-decision", input: PLAN_DECISION as unknown as Record<string, unknown> },
}

/** The hard bound each sample must disclose. */
const BOUNDS: Readonly<Record<string, readonly [string, number]>> = {
  plan_image: ["images", 1],
  plan_speech: ["input_characters", 19],
  plan_video: ["video_seconds", 8],
  plan_transcription: ["audio_bytes", 3],
  plan_message: ["output_tokens", 512],
  plan_batch: ["output_tokens", 128],
  plan_decision: ["input_characters", JSON.stringify(PLAN_DECISION.state).length + JSON.stringify(PLAN_DECISION.questions).length],
}

test("every declared action names one preview and one commit, and its combined effects spend", () => {
  assert.deepEqual(
    manifest.actions.map((action) => [action.id, action.effects, action.reversible, action.preview, action.commit]),
    [
      ["openrouter.image", ["spend"], false, "plan_image", "commit_image"],
      ["openrouter.speech", ["spend"], false, "plan_speech", "commit_speech"],
      ["openrouter.video", ["spend"], false, "plan_video", "commit_video"],
      ["openrouter.transcription", ["spend"], false, "plan_transcription", "commit_transcription"],
      ["openrouter.message", ["spend"], false, "plan_message", "commit_message"],
      ["openrouter.batch", ["spend"], false, "plan_batch", "commit_batch"],
      ["openrouter.decision", ["spend"], false, "plan_decision", "commit_decision"],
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
  assert.equal(manifest.actions.some((action) => action.id === "openrouter.decision"), true)
})

test("every preview discloses its exact request, target, private payload, routing and hard bound, and never calls the vendor", async () => {
  for (const [method, input] of Object.entries(SAMPLES)) {
    const runtime = fresh()
    const planned = await preview(runtime, method, input)
    const expected = EXPECTED[method]
    assert.ok(expected !== undefined, method)
    assert.deepEqual(runtime.fake.calls, [], `${method} must not call the vendor`)
    assert.equal(planned.method, `commit_${method.slice("plan_".length)}`, method)
    assert.equal(planned.account, "work")
    assert.equal(planned.trust, "untrusted")
    assert.equal("request" in planned, false, "the request is public inside output, not hidden beside it")
    assert.deepEqual(planned.output.request, expected.input, `${method}'s vendor request`)
    assert.deepEqual(planned.output.target, {
      account: "work",
      server: "openrouter-work",
      endpoint: "https://mcp.openrouter.ai/mcp",
      tool: expected.tool,
      model: expected.input.model,
      routing: planned.output.routing,
    })
    assert.ok(planned.output.routing.length > 0, method)
    assert.ok(planned.output.private_payload.length > 0, method)
    for (const field of planned.output.private_payload) assert.ok(Object.hasOwn(expected.input, field), `${method}: ${field}`)
    assert.equal(planned.output.spend_bound.calls, 1, method)
    assert.deepEqual([planned.output.spend_bound.unit, planned.output.spend_bound.max], BOUNDS[method], method)
    assert.ok(planned.output.spend_bound.detail.length > 0, method)
    assert.ok(planned.changes.length >= 1 && planned.changes.length <= 20, method)
    for (const line of planned.changes) assert.ok(line.length >= 1 && line.length <= 500, `${method}: ${line.length} characters`)
    assert.ok(planned.changes.some((line) => line.includes("Hard request bound")), method)
    assert.deepEqual(planned.cost, {
      kind: "unknown",
      unit: "calls",
      limit: 1,
      note: "OpenRouter's USD price is unknown at preview; one vendor call is bounded by spend_bound.",
    }, method)
    assert.equal("usd_micros" in planned.cost, false, method)
    assert.match(planned.output.cost_detail, /Hard request bound/, method)
    assert.match(planned.output.cost_detail, /one vendor call/, method)
    assert.match(planned.output.cost_detail, /runs the confirmed OpenRouter tool once/, method)
    assert.match(planned.output.cost_detail, /USD price is unknown at preview/, method)
    assert.match(planned.output.cost_detail, /No local host USD ceiling/, method)
    assert.doesNotMatch(planned.output.cost_detail, /only hard USD cap/, method)
    assert.deepEqual(planned.output.price, {
      status: "unresolved",
      currency: "USD",
      source: "OpenRouter list-model-endpoints, a free read; the commit does not read it",
      detail: planned.output.price.detail,
    })
    assert.match(planned.output.price.detail, /states no USD price or zero placeholder/)
    assert.equal("usd" in planned.output.price, false, `${method} must not claim a preview USD price`)
    assert.equal("usd_micros" in planned.output.price, false, `${method} must not claim preview microdollars`)
    assert.ok(planned.reaches !== undefined && planned.reaches.length === 2, method)
    assert.equal(planned.output.account, "work")
    assert.equal(planned.output.model, expected.input.model)
    assert.equal(planned.output.trust, "untrusted")
  }
})

test("every commit sends exactly the vendor input its preview kept, once", async () => {
  for (const [method, input] of Object.entries(SAMPLES)) {
    const runtime = fresh()
    const expected = EXPECTED[method]
    assert.ok(expected !== undefined, method)
    runtime.fake.answers.set(expected.tool, {
      output: { data: { id: "gen-fixture-1", generation_id: "gen-fixture-1", total_cost: "0.000003" } },
    })
    const commitMethod = manifest.actions.find((action) => action.preview === method)?.commit
    assert.ok(commitMethod !== undefined, method)
    const answer = (await commit(runtime, method, commitMethod, input)) as Record<string, unknown>
    const paidCalls = runtime.fake.calls.filter((call) => call.tool === expected.tool)
    assert.equal(paidCalls.length, 1, `${method} must call the vendor once`)
    const call = paidCalls[0]
    assert.equal(call?.account, "work")
    assert.equal(call?.tool, expected.tool)
    assert.deepEqual(call?.input, expected.input)
    assert.equal(runtime.fake.calls.length, 1, `${method} must not read pricing or key limits before the vendor call`)
    assert.equal(answer["account"], "work")
    assert.equal(answer["trust"], "untrusted")
    const output = answer["output"] as Record<string, unknown>
    assert.equal(output["account"], "work")
    assert.equal(output["model"], expected.input["model"])
    assert.equal(output["id"], "gen-fixture-1")
    assert.equal("request" in output, false, "a commit answer carries no preview disclosure")
    const usage = output["usage"] as Record<string, unknown>
    assert.equal(usage["status"], "measured", `${method} records exact provider cost`)
    assert.equal(usage["currency"], "USD", method)
    assert.equal(usage["usd_micros"], 3, method)
    assert.equal(usage["source"], `provider answer total_cost for ${expected.tool}`, method)
  }
})

test("a commit reports exact provider-measured usage when present and still answers without usage when total_cost is absent or unconvertible", async () => {
  const measured = fresh()
  measured.fake.answers.set("send-message", { output: { data: { id: "gen-usage-1", total_cost: "0.000003" } } })
  const answer = (await commit(measured, "plan_message", "commit_message", sample("plan_message"))) as Record<string, unknown>
  assert.deepEqual((answer["output"] as Record<string, unknown>)["usage"], {
    status: "measured",
    currency: "USD",
    usd_micros: 3,
    source: "provider answer total_cost for send-message",
    detail: "Provider-reported cost for this call; reconcile with get-generation, get-batch or get-video when available.",
  })

  for (const badCost of ["0.0000002", "-1", "not-a-cost", null]) {
    const unconvertible = fresh()
    unconvertible.fake.answers.set("send-message", { output: { text: "Kept reply.", data: { id: "gen-usage-bad", total_cost: badCost } } })
    const result = (await commit(unconvertible, "plan_message", "commit_message", sample("plan_message"))) as Record<string, unknown>
    const output = result["output"] as Record<string, unknown>
    assert.equal(output["id"], "gen-usage-bad", String(badCost))
    assert.equal(output["text"], "Kept reply.", String(badCost))
    assert.equal("usage" in output, false, String(badCost))
    assert.equal(unconvertible.fake.calls.filter((call) => call.tool === "send-message").length, 1, "the paid call is not retried")
  }

  const cases: readonly [string, string, string, Record<string, unknown>, string][] = [
    ["plan_message", "commit_message", "send-message", { id: "gen-no-cost-msg", generation_id: "gen-1", text: "Hello back." }, "id"],
    ["plan_image", "commit_image", "generate-image", { generation_id: "gen-no-cost-img", image_url: "https://cdn.example/out.png" }, "generation_id"],
    ["plan_video", "commit_video", "generate-video", { job_id: "job-no-cost-vid", status: "pending" }, "job_id"],
    ["plan_batch", "commit_batch", "send-batch", { batch_id: "batch-no-cost-1", status: "validating" }, "batch_id"],
  ]
  for (const [planMethod, commitMethod, tool, data, idKey] of cases) {
    const missing = fresh()
    missing.fake.answers.set(tool, { output: { data } })
    const result = (await commit(missing, planMethod, commitMethod, sample(planMethod))) as Record<string, unknown>
    const output = result["output"] as Record<string, unknown>
    assert.equal(output[idKey], data[idKey], tool)
    assert.equal("usage" in output, false, `${tool} omits usage when total_cost is absent`)
    assert.equal(missing.fake.calls.filter((call) => call.tool === tool).length, 1, `${tool} is not retried`)
  }
})

test("media commits pass on https links, file and image parts, all ids, and the 24-hour note only when stated", async () => {
  const image = fresh()
  image.fake.answers.set("generate-image", {
    output: {
      generation_id: "gen-img-media-1",
      job_id: "job-img-1",
      batch_id: "batch-img-1",
      artifact_location: "https://cdn.example/generated/pic.png",
      expires_in: 86400,
    },
    content: [
      { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" },
      { type: "file", name: "pic.png", mimeType: "image/png", url: "https://cdn.example/generated/pic-file.png" },
    ],
  })
  const imgResult = (await commit(image, "plan_image", "commit_image", sample("plan_image"))) as Record<string, unknown>
  const imgOut = imgResult["output"] as Record<string, unknown>
  assert.equal(imgOut["generation_id"], "gen-img-media-1")
  assert.equal(imgOut["job_id"], "job-img-1")
  assert.equal(imgOut["batch_id"], "batch-img-1")
  assert.deepEqual(imgOut["links"], [
    { field: "artifact_location", url: "https://cdn.example/generated/pic.png" },
    { field: "content[1].url", url: "https://cdn.example/generated/pic-file.png" },
  ])
  const parts = imgOut["parts"] as readonly { field: string; part: Record<string, unknown> }[]
  assert.equal(parts.length, 2)
  assert.equal(parts[0]?.part["type"], "image")
  assert.equal(parts[1]?.part["type"], "file")
  assert.equal(imgOut["note"], "The returned link is valid for 24 hours.")

  const speech = fresh()
  speech.fake.answers.set("generate-speech", {
    content: [
      { type: "text", text: "Audio ready at https://cdn.example/speech/out.mp3 (this link is valid for 24 hours)." },
    ],
  })
  const speechResult = (await commit(speech, "plan_speech", "commit_speech", sample("plan_speech"))) as Record<string, unknown>
  const speechOut = speechResult["output"] as Record<string, unknown>
  assert.deepEqual(speechOut["links"], [{ field: "content[0].text", url: "https://cdn.example/speech/out.mp3" }])
  assert.equal(speechOut["note"], "The returned link is valid for 24 hours.")
  assert.equal(speechOut["text"], "Audio ready at https://cdn.example/speech/out.mp3 (this link is valid for 24 hours).")

  const noExpiry = fresh()
  noExpiry.fake.answers.set("generate-image", { output: { data: { id: "gen-no-exp", nested: { download: "https://cdn.example/perm.png" } } } })
  const noExpOut = ((await commit(noExpiry, "plan_image", "commit_image", sample("plan_image"))) as Record<string, unknown>)["output"] as Record<string, unknown>
  assert.deepEqual(noExpOut["links"], [{ field: "data.nested.download", url: "https://cdn.example/perm.png" }])
  assert.equal("note" in noExpOut, false)
})

test("send commits preserve id, generation_id, job_id and batch_id when returned", async () => {
  const runtime = fresh()
  runtime.fake.answers.set("send-batch", {
    output: { data: { id: "req-1", generation_id: "gen-b-1", job_id: "job-b-1", batch_id: "batch-b-1", status: "validating" } },
  })
  const output = ((await commit(runtime, "plan_batch", "commit_batch", sample("plan_batch"))) as Record<string, unknown>)["output"] as Record<string, unknown>
  assert.equal(output["id"], "req-1")
  assert.equal(output["generation_id"], "gen-b-1")
  assert.equal(output["job_id"], "job-b-1")
  assert.equal(output["batch_id"], "batch-b-1")
  assert.equal(output["status"], "validating")
})

test("a transcription commit answers the transcript text, and a message commit the answer's text", async () => {
  const stt = fresh()
  stt.fake.answers.set("transcribe-audio", {
    content: [{ type: "text", text: JSON.stringify({ data: { text: "A short transcript.", id: "gen-stt-1", total_cost: "0.000003" } }) }],
  })
  const transcribed = (await commit(stt, "plan_transcription", "commit_transcription", sample("plan_transcription"))) as Record<string, unknown>
  assert.equal((transcribed["output"] as Record<string, unknown>)["text"], "A short transcript.")

  const chat = fresh()
  chat.fake.answers.set("send-message", { output: { text: "The release is fine.", data: { total_cost: "0.000003" } } })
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

test("a commit refuses a changed request or a changed bound, before the vendor is asked", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_image", sample("plan_image"))
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_image
  assert.ok(handler !== undefined)
  const badRequest = { ...planned, output: { ...planned.output, request: { ...planned.output.request, aspect_ratio: "28:9" } } }
  const wrongSchema = await refusalOf(() => handler.run({ planId: "plan_mutated_1" }, { ...callFor("work"), plan: badRequest }))
  assert.equal(wrongSchema.code, "PLAN_INVALID")
  assert.match(wrongSchema.message, /not the one commit_image's preview answered/)

  const changedBound = { ...planned, output: { ...planned.output, spend_bound: { ...planned.output.spend_bound, max: 2 } } }
  const mismatched = await refusalOf(() => handler.run({ planId: "plan_bound_1" }, { ...callFor("work"), plan: changedBound }))
  assert.equal(mismatched.code, "PLAN_INVALID")

  const changedTarget = { ...planned, output: { ...planned.output, target: { ...planned.output.target, model: "another/model" } } }
  const retargeted = await refusalOf(() => handler.run({ planId: "plan_target_1" }, { ...callFor("work"), plan: changedTarget }))
  assert.equal(retargeted.code, "PLAN_INVALID")
  assert.equal(runtime.fake.calls.length, 0, "a changed request, bound or target never reaches the vendor")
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

test("invalid or missing required inputs are refused", async () => {
  const runtime = fresh()
  const cases: readonly [string, Record<string, unknown>, RegExp][] = [
    ["plan_message", { model: "openai/gpt-5-mini", message: "Hello" }, /max_tokens is missing/],
    ["plan_video", { model: "google/veo-3", prompt: "A harbour." }, /duration is missing/],
    ["plan_video", { model: "google/veo-3", prompt: "A harbour.", duration: 0 }, /duration is 0/],
    ["plan_transcription", { model: "openai/whisper-large-v3" }, /carries no audio/],
    ["plan_transcription", { model: "openai/whisper-large-v3", audio_url: "https://example.com/clip.mp3", audio_base64: "QUJD", format: "mp3" }, /both audio_url and audio_base64/],
    ["plan_transcription", { model: "openai/whisper-large-v3", audio_base64: "QUJD" }, /without format/],
    [
      "plan_batch",
      { endpoint: "/v1/chat/completions", model: "openai/gpt-5-mini", requests: [{ custom_id: "r", body: { messages: [] } }] },
      /at least one message/,
    ],
  ]
  for (const [method, input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, method, input))
    assert.equal(refusal.code, "INPUT_INVALID", `${method}: ${JSON.stringify(input).slice(0, 80)}`)
    assert.match(refusal.message, message)
  }
  assert.equal(runtime.fake.calls.length, 0)
  const handlers = (await import("../../src/handlers/index.ts")).handlersFor(runtime)
  assert.ok(handlers.plan_decision !== undefined)
  assert.ok(handlers.commit_decision !== undefined)
  assert.equal(manifest.methods["mcp:send-decision"]?.effect, undefined)
  assert.equal(manifest.methods["mcp:send-decision"]?.class, "send")
})

test("transcription from audio_url and previously refused batches succeed and state length unknown", async () => {
  const stt = fresh()
  const urlInput = { model: "openai/whisper-large-v3", audio_url: "https://example.com/clip.mp3" }
  const sttPlan = await preview(stt, "plan_transcription", urlInput)
  assert.deepEqual(sttPlan.output.request, urlInput)
  assert.deepEqual(sttPlan.output.private_payload, ["audio_url"])
  assert.equal(sttPlan.output.spend_bound.unit, "requests")
  assert.equal(sttPlan.output.spend_bound.max, 1)
  assert.match(sttPlan.output.spend_bound.detail, /length unknown/)
  assert.ok(sttPlan.changes.some((line) => line.includes("length unknown")))
  stt.fake.answers.set("transcribe-audio", { output: { text: "From URL." } })
  const sttOut = ((await commit(stt, "plan_transcription", "commit_transcription", urlInput)) as Record<string, unknown>)["output"] as Record<string, unknown>
  assert.equal(sttOut["text"], "From URL.")
  assert.deepEqual(stt.fake.calls[0]?.input, urlInput)

  for (const [endpoint, body] of [
    ["/v1/embeddings", { input: "Hello world" }],
    ["/v1/audio/speech", { input: "Speak this", voice: "alloy" }],
    ["/v1/chat/completions", { messages: [{ role: "user", content: "Hi" }], temperature: 0.2 }],
  ] as const) {
    const rt = fresh()
    const batchInput = { endpoint, model: "openai/gpt-5-mini", requests: [{ custom_id: "r1", body }] }
    const planned = await preview(rt, "plan_batch", batchInput)
    assert.deepEqual(planned.output.request, batchInput)
    assert.equal(planned.output.spend_bound.unit, "requests")
    assert.equal(planned.output.spend_bound.max, 1)
    assert.ok(planned.changes.some((line) => line.includes("length unknown")), endpoint)
    rt.fake.answers.set("send-batch", { output: { data: { batch_id: "batch-ok-1", status: "validating" } } })
    const out = ((await commit(rt, "plan_batch", "commit_batch", batchInput)) as Record<string, unknown>)["output"] as Record<string, unknown>
    assert.equal(out["batch_id"], "batch-ok-1")
    assert.deepEqual(rt.fake.calls[0]?.input, batchInput)
  }

  const withTemp = fresh()
  const boundedTemp = {
    endpoint: "/v1/chat/completions",
    model: "openai/gpt-5-mini",
    requests: [{ custom_id: "r1", body: { messages: [{ role: "user", content: "Hi" }], max_tokens: 64, temperature: 0.3 } }],
  }
  const boundedPlan = await preview(withTemp, "plan_batch", boundedTemp)
  assert.deepEqual([boundedPlan.output.spend_bound.unit, boundedPlan.output.spend_bound.max], ["output_tokens", 64])
  assert.deepEqual(boundedPlan.output.request, boundedTemp)
})

test("a responses batch accepts max_output_tokens as its hard bound", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_batch", {
    endpoint: "/v1/responses",
    model: "openai/gpt-5-mini",
    requests: [
      { custom_id: "a", body: { input: "Hello", max_output_tokens: 40 } },
      { custom_id: "b", body: { input: "Again", max_output_tokens: 60 } },
    ],
  })
  assert.deepEqual([planned.output.spend_bound.unit, planned.output.spend_bound.max], ["output_tokens", 100])
})

test("a paid commit still runs on stock OpenCode when pricing and key-limit reads are unavailable", async () => {
  const runtime = fresh()
  runtime.fake.failures.set("work:list-model-endpoints", { afterDispatch: false, error: new Error("pricing read failed") })
  runtime.fake.failures.set("work:get-current-key", { afterDispatch: false, error: new Error("key read failed") })
  runtime.fake.answers.set("send-batch", { output: { data: { id: "batch-stock-1", status: "validating", total_cost: "0.000003" } } })
  const answer = (await commit(runtime, "plan_batch", "commit_batch", {
    endpoint: "/v1/chat/completions",
    model: "openai/gpt-5-mini",
    requests: [
      { custom_id: "a", body: { messages: [{ role: "user", content: "One" }], max_tokens: 8 } },
      { custom_id: "b", body: { messages: [{ role: "user", content: "Two" }], max_tokens: 8 } },
    ],
  })) as Record<string, unknown>
  assert.equal((answer["output"] as Record<string, unknown>)["id"], "batch-stock-1")
  assert.equal(runtime.fake.calls.filter((call) => call.tool === "send-batch").length, 1)
  assert.equal(runtime.fake.calls.some((call) => call.tool === "list-model-endpoints" || call.tool === "get-current-key"), false)
})

test("the video preview refuses a request that sets both resolution and size", async () => {
  const runtime = fresh()
  const refusal = await refusalOf(() => preview(runtime, "plan_video", { model: "google/veo-3", duration: 8, resolution: "1080p", size: "1920x1080" }))
  assert.equal(refusal.code, "INPUT_INVALID")
  assert.match(refusal.message, /both resolution and size/)
})

test("the batch preview refuses an empty request list, a duplicate custom id, and a foreign endpoint", async () => {
  const runtime = fresh()
  const base = { endpoint: "/v1/chat/completions", model: "openai/gpt-5-mini" }
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ ...base, requests: [] }, /at least one request/],
    [{ ...base, requests: [{ custom_id: "r", body: { messages: [{ role: "user", content: "x" }], max_tokens: 1 } }, { custom_id: "r", body: { messages: [{ role: "user", content: "x" }], max_tokens: 1 } }] }, /two requests use the custom id r/],
    [{ ...base, endpoint: "/v2/whatever", requests: [{ custom_id: "r", body: { messages: [{ role: "user", content: "x" }], max_tokens: 1 } }] }, /endpoint is "\/v2\/whatever"/],
    [{ ...base, requests: [{ custom_id: "r", body: "not an object" }] }, /carries no body object/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_batch", input))
    assert.equal(refusal.code, "INPUT_INVALID")
    assert.match(refusal.message, message)
  }
})

test("the batch preview refuses non-canonical bodies that could override model, provider or token bounds", async () => {
  const runtime = fresh()
  const base = { endpoint: "/v1/chat/completions", model: "openai/gpt-5-mini" }
  const goodBody = { messages: [{ role: "user", content: "Hello" }], max_tokens: 8 }
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ ...base, requests: [{ custom_id: "r", body: { ...goodBody, model: "another/model" } }] }, /carries model, which can change/],
    [{ ...base, requests: [{ custom_id: "r", body: { ...goodBody, models: ["another/model"] } }] }, /carries models, which can change/],
    [{ ...base, requests: [{ custom_id: "r", body: { ...goodBody, provider: { only: ["other"] } } }] }, /carries provider, which can change/],
    [{ ...base, requests: [{ custom_id: "r", body: { ...goodBody, max_completion_tokens: 999 } }] }, /carries max_completion_tokens, which can change/],
    [{ ...base, requests: [{ custom_id: "r", body: { messages: [{ role: "user", content: "" }], max_tokens: 8 } }] }, /content is empty/],
    [{ ...base, endpoint: "/v1/responses", requests: [{ custom_id: "r", body: { input: "Hello", max_tokens: 8 } }] }, /max_output_tokens/],
    [{ ...base, endpoint: "/v1/messages", requests: [{ custom_id: "r", body: { messages: [{ role: "system", content: "Hello" }], max_tokens: 8 } }] }, /role is "system"/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_batch", input))
    assert.equal(refusal.code, "INPUT_INVALID", JSON.stringify(input))
    assert.match(refusal.message, message)
  }
  assert.equal(runtime.fake.calls.length, 0)
})

test("a commit refuses a plan whose batch body gained a hidden model or token override", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_batch", {
    endpoint: "/v1/chat/completions",
    model: "openai/gpt-5-mini",
    requests: [{ custom_id: "r", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 8 } }],
  })
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_batch
  assert.ok(handler !== undefined)
  const mutated = {
    ...planned,
    output: {
      ...planned.output,
      request: {
        ...planned.output.request,
        requests: [{ custom_id: "r", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 8, model: "another/model" } }],
      },
    },
  }
  const refusal = await refusalOf(() => handler.run({ planId: "plan_batch_hidden_1" }, { ...callFor("work"), plan: mutated }))
  assert.equal(refusal.code, "PLAN_INVALID")
  assert.equal(runtime.fake.calls.length, 0)
})

test("a tampered unknown-price plan is refused before the vendor is asked", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_message", sample("plan_message"))
  const handler = (await import("../../src/handlers/index.ts")).handlersFor(runtime).commit_message
  assert.ok(handler !== undefined)
  const variants = [
    { ...planned, cost: { usd_micros: 0, currency: "USD", kind: "bound" } },
    { ...planned, cost: { ...planned.cost, kind: "bound" } },
    { ...planned, cost: { ...planned.cost, unit: "images" } },
    { ...planned, cost: { ...planned.cost, limit: -1 } },
    { ...planned, cost: { ...planned.cost, note: "x".repeat(161) } },
    { ...planned, cost: { ...planned.cost, usd_micros: 1 } },
  ]
  for (const stored of variants) {
    const refusal = await refusalOf(() => handler.run({ planId: "plan_bad_cost" }, { ...callFor("work"), plan: stored }))
    assert.equal(refusal.code, "PLAN_INVALID")
  }
  assert.equal(runtime.fake.calls.length, 0)
})

test("the seven action-backed raw tools keep their routes, and the shared guard asks on them under ask-changes", async () => {
  assert.deepEqual(Object.keys(MCP_ROUTES).sort(), [
    "generate-image",
    "generate-speech",
    "generate-video",
    "send-batch",
    "send-decision",
    "send-message",
    "transcribe-audio",
  ])
  const allowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases: ["work"], manifest, routes: MCP_ROUTES })
  for (const tool of Object.keys(MCP_ROUTES)) {
    assert.equal(manifest.methods[`mcp:${tool}`]?.effect, undefined, tool)
    assert.match(allowance.routeFor(tool)?.plan ?? "", /^plan_/)
    assert.match(allowance.routeFor(tool)?.commit ?? "", /^commit_/)
  }
  assert.equal(manifest.methods["mcp:*"], undefined)
  const { registered } = await import("../support/register.ts")
  const runtime = fresh()
  const plugin = await registered(runtime, { mcpGuard: allowance }, {
    pluginOptions: { accounts: { work: {}, personal: {} }, access: "ask-changes" },
  })
  try {
    const action = "openrouter-work_generate-image"
    const direct: GuardEvent = {
      sessionID: "ses_register",
      agent: "build",
      action,
      resources: ["*"],
      effect: "allow" as const,
      metadata: {},
      source: { type: "tool" as const, messageID: "msg_guard", id: "call_direct" },
    }
    await plugin.evaluate(direct)
    assert.equal(direct.effect, "ask")
    assert.equal(direct.metadata?.required, true)
    assert.equal(direct.metadata?.cost, "price unknown")
    const release = allowance.dispatch("call_inner", action)
    const inner: GuardEvent = { ...direct, effect: "ask", source: { type: "tool", messageID: "msg_guard", id: "call_inner" } }
    await plugin.evaluate(inner)
    assert.equal(inner.effect, "allow")
    release()
    const after: GuardEvent = { ...direct, effect: "allow", source: { type: "tool", messageID: "msg_guard", id: "call_inner" } }
    await plugin.evaluate(after)
    assert.equal(after.effect, "ask")
  } finally {
    await plugin.dispose()
  }
})

test("the shared guard allows a direct action-backed raw tool under the default access all", async () => {
  const allowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases: ["work"], manifest, routes: MCP_ROUTES })
  const { registered } = await import("../support/register.ts")
  const runtime = fresh()
  const plugin = await registered(runtime, { mcpGuard: allowance })
  try {
    const direct: GuardEvent = {
      sessionID: "ses_register",
      agent: "build",
      action: "openrouter-work_generate-image",
      resources: ["*"],
      effect: "allow" as const,
      metadata: {},
      source: { type: "tool" as const, messageID: "msg_guard", id: "call_direct" },
    }
    await plugin.evaluate(direct)
    assert.equal(direct.effect, "allow")
  } finally {
    await plugin.dispose()
  }
})

test("the decision preview validates its question kinds and its commit enforces the stored plan", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_decision", sample("plan_decision"))
  assert.equal(planned.method, "commit_decision")
  assert.deepEqual(planned.output.spend_bound, {
    calls: 1,
    unit: "input_characters",
    max: BOUNDS.plan_decision?.[1],
    detail: planned.output.spend_bound.detail,
  })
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
  assert.equal(runtime.fake.calls.length, 0)
})

test("the message preview refuses a malformed provider routing and an unknown reasoning effort", async () => {
  const runtime = fresh()
  const base = { model: "openai/gpt-5-mini", message: "Hello", max_tokens: 100 }
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ ...base, provider: { order: ["fireworks"], unknown: true } }, /unknown, which this action does not take/],
    [{ ...base, provider: { sort: "cheapest" } }, /sort is "cheapest"/],
    [{ ...base, provider: "fireworks" }, /provider is not an object/],
    [{ ...base, reasoning_effort: "extreme" }, /reasoning_effort is "extreme"/],
    [{ ...base, max_tokens: 0 }, /max_tokens is 0/],
  ]
  for (const [input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, "plan_message", input))
    assert.equal(refusal.code, "INPUT_INVALID", JSON.stringify(input).slice(0, 60))
    assert.match(refusal.message, message)
  }
})

test("provider routing and fallback are disclosed in the message preview", async () => {
  const runtime = fresh()
  const planned = await preview(runtime, "plan_message", {
    model: "openai/gpt-5-mini",
    message: "Hello",
    max_tokens: 100,
    provider: { only: ["fireworks"], allow_fallbacks: false },
  })
  assert.match(planned.output.routing, /only fireworks/)
  assert.match(planned.output.routing, /fallbacks disabled/)
  assert.deepEqual(planned.output.private_payload, ["message"])
  assert.ok(planned.changes.some((line) => line.includes("private payload fields: message")))
})

test("a preview's request over the plan's budget is refused rather than stored", async () => {
  const runtime = fresh()
  const refusal = await refusalOf(() =>
    preview(runtime, "plan_batch", {
      endpoint: "/v1/chat/completions",
      model: "openai/gpt-5-mini",
      requests: Array.from({ length: 40 }, (_, at) => ({ custom_id: `r${at}`, body: { messages: [{ role: "user", content: "x".repeat(2_000) }], max_tokens: 1 } })),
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
    max_tokens: 512,
  })
  assert.ok(planned.changes.length > 0)
  for (const line of planned.changes) {
    assert.ok(line.length <= 500, `${line.length} characters`)
    assert.equal(/[\r\n]/.test(line), false, "a change line is one line")
  }
  assert.match(planned.changes[0] ?? "", /Target: account work/)
  assert.equal(planned.output.request["message"], "x".repeat(20_000))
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
  assert.equal("units" in source.cost, false, "a free source declares no price units")
  assert.deepEqual(source.operations, ["get-credits"])
  assert.equal(manifest.methods.credits?.operations?.[0], "get-credits")
})

// ── The bus event ──────────────────────────────────────────────────────

test("a commit emits changed for the credits source its action applies to", async () => {
  const runtime = fresh()
  runtime.fake.answers.set("generate-image", { output: { data: { id: "gen-bus-1", total_cost: "0.000003" } } })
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
  "generate-image": { data: { id: "gen-img-act-1", generation_id: "gen-img-act-1", total_cost: "0.000003" } },
  "generate-speech": { data: { id: "gen-audio-act-1", generation_id: "gen-audio-act-1", total_cost: "0.000003" } },
  "generate-video": { data: { job_id: "gen-vid-act-1", status: "pending", total_cost: "0.000003" } },
  "transcribe-audio": { data: { id: "gen-stt-act-1", text: "A short transcript.", total_cost: "0.000003" } },
  "send-message": { data: { id: "gen-chat-act-1", generation_id: "gen-chat-act-1", total_cost: "0.000003" } },
  "send-batch": { data: { id: "batch-act-1", status: "validating", total_cost: "0.000003" } },
  "send-decision": { data: { id: "gen-decision-act-1", answers: { ship: true }, total_cost: "0.000003" } },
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
test("every action previews and commits through the real register and act() on stock OpenCode", async () => {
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
  }, { pluginOptions: { accounts: { work: {}, personal: {} }, access: "ask-changes" } })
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
      const previewOutput = previewed.preview.output as Preview["output"]
      assert.equal(previewOutput.account, "work", entry.id)
      assert.equal(previewOutput.model, sample(entry.preview).model, entry.id)
      assert.deepEqual(previewOutput.request, EXPECTED[entry.preview]?.input, entry.id)
      assert.equal(previewOutput.spend_bound.calls, 1, entry.id)
      assert.deepEqual(previewed.preview.cost, {
        kind: "unknown",
        unit: "calls",
        limit: 1,
        note: "OpenRouter's USD price is unknown at preview; one vendor call is bounded by spend_bound.",
      }, entry.id)
      assert.equal(runtime.fake.calls.length, before, `${entry.id} preview must not call the vendor`)

      const planId = previewed.preview.planId
      const committed = await act(host, {
        installed: plugin.installed,
        action: entry.id,
        grant,
        consumer,
        phase: "commit",
        planId,
      })
      assert.equal(committed.ok, true, `${entry.id} commit: ${JSON.stringify(committed)}`)
      if (!committed.ok || committed.phase !== "commit") return
      const output = committed.result.output as Record<string, unknown>
      assert.equal(committed.result.trust, "untrusted", entry.id)
      assert.equal(output.trust, "untrusted", `${entry.id}'s output carries its own untrusted mark`)
      assert.equal(output.account, "work", entry.id)
      assert.equal(output.model, sample(entry.preview).model, entry.id)
      assert.equal(runtime.fake.calls.length, before + 1, `${entry.id} commit runs the vendor once`)
      assert.equal(runtime.fake.calls.at(-1)?.tool, entry.tool, entry.id)
      const ask = plugin.assertions.find((assertion) => assertion.action === `openrouter.${entry.commit}`)
      assert.ok(ask !== undefined, entry.id)
      assert.equal(ask.metadata?.required, true, entry.id)
      assert.equal(typeof ask.metadata?.input, "object", entry.id)
      assert.equal(ask.save, undefined, entry.id)

      const replayed = await act(host, {
        installed: plugin.installed,
        action: entry.id,
        grant,
        consumer,
        phase: "commit",
        planId,
      })
      assert.equal(replayed.ok, true, `${entry.id} replay answers the recorded result`)
      if (replayed.ok && replayed.phase === "commit") assert.deepEqual(replayed.result.output, committed.result.output)
      assert.equal(runtime.fake.calls.length, before + 1, `${entry.id} replay never reaches the vendor`)
    }

    // A signed grant on an unhosted unknown-price plan stays strictly USD-bounded and refuses before dispatch.
    const entry = ACTS[0] as ActCase
    assert.ok(entry !== undefined)
    const beforeGrant = runtime.fake.calls.length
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
    const signedCommit = await act(host, {
      installed: plugin.installed,
      action: entry.id,
      grant: { consumer, action: entry.id, account: "work", manifestHash: plugin.installed.hash },
      consumer,
      phase: "commit",
      planId: previewed.preview.planId,
      grantToken: signed(entry, { planId: previewed.preview.planId }),
    })
    assert.equal(signedCommit.ok, false)
    if (!signedCommit.ok) {
      assert.equal(signedCommit.failure.code, "UNAVAILABLE")
      assert.match(signedCommit.failure.message, /unknown-price cost|exact USD micros/i)
    }
    assert.equal(runtime.fake.calls.length, beforeGrant, "the signed-grant path dispatches nothing")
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
  assert.equal(planned.output.request["prompt"], "A lighthouse at dusk.\n\tWatercolour, wide.\nNo people.")

  const speech = await preview(runtime, "plan_speech", {
    model: "mistralai/voxtral-mini-tts-2603",
    input: "Line one.\nLine two.",
    instructions: "Slow.\nQuiet.",
  })
  assert.equal(speech.output.request["input"], "Line one.\nLine two.")
  assert.equal(speech.output.request["instructions"], "Slow.\nQuiet.")

  const message = await preview(runtime, "plan_message", {
    model: "openai/gpt-5-mini",
    message: "Summarise this:\n1. one\n2. two",
    system: "You are terse.\nAnswer in one line.",
    max_tokens: 100,
  })
  assert.equal(message.output.request["message"], "Summarise this:\n1. one\n2. two")
  assert.equal(message.output.request["system"], "You are terse.\nAnswer in one line.")
  assert.equal(runtime.fake.calls.length, 0)
})

test("a NUL or an escape in a prompt or a message is still refused, and a single-line field stays single-line", async () => {
  const runtime = fresh()
  const cases: readonly [string, Record<string, unknown>, RegExp][] = [
    ["plan_image", { model: "openai/gpt-5-mini", prompt: "A scene.\u0000" }, /prompt holds a control character/],
    ["plan_image", { model: "openai/gpt-5-mini", prompt: "A scene.\u001b[31m" }, /prompt holds a control character/],
    ["plan_speech", { model: "mistralai/voxtral-mini-tts-2603", input: "Speak.\u0000" }, /input holds a control character/],
    ["plan_message", { model: "openai/gpt-5-mini", message: "Hello\u001b", max_tokens: 10 }, /message holds a control character/],
    ["plan_message", { model: "openai/gpt-5-mini", message: "Hello", system: "Be terse.\u0007", max_tokens: 10 }, /system holds a control character/],
    ["plan_image", { model: "openai/gpt-5-mini\nsecond", prompt: "A scene." }, /model holds a control character/],
  ]
  for (const [method, input, message] of cases) {
    const refusal = await refusalOf(() => preview(runtime, method, input))
    assert.equal(refusal.code, "INPUT_INVALID", `${method}: ${JSON.stringify(input).slice(0, 60)}`)
    assert.match(refusal.message, message)
  }
  assert.equal(runtime.fake.calls.length, 0)
})

// ── A structured vendor answer ────────────────────────────────────────

test("a structured answer is read by its own fields: text and transcript", async () => {
  const stt = fresh()
  stt.fake.answers.set("transcribe-audio", { output: { text: "A short fixture transcript.", id: "gen-stt-structured", total_cost: "0.000003" } })
  const transcribed = (await commit(stt, "plan_transcription", "commit_transcription", sample("plan_transcription"))) as Record<string, unknown>
  assert.equal((transcribed["output"] as Record<string, unknown>)["text"], "A short fixture transcript.")

  const wrapped = fresh()
  wrapped.fake.answers.set("transcribe-audio", {
    output: { id: "gen-stt-wrapped", data: { transcript: "A wrapped transcript.", total_cost: "0.000003" } },
  })
  const nested = (await commit(wrapped, "plan_transcription", "commit_transcription", sample("plan_transcription"))) as Record<string, unknown>
  assert.equal((nested["output"] as Record<string, unknown>)["text"], "A wrapped transcript.")
})

test("the recorded fixture keeps a transcript on transcription", async () => {
  const recorded = JSON.parse((await import("node:fs")).readFileSync(new URL("../../fixtures/conformance.json", import.meta.url), "utf8")) as {
    readonly actions: readonly { readonly id: string; readonly commit: { readonly answer: { readonly output: Record<string, unknown> } } }[]
  }
  const transcription = recorded.actions.find((item) => item.id === "openrouter.transcription")
  assert.equal(transcription?.commit.answer.output["text"], "A short fixture transcript.")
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
  const bytes = Buffer.byteLength(JSON.stringify(planned.output.request), "utf8")
  assert.ok(bytes < 48_000, `the largest schema-valid request is ${bytes} bytes`)
  const planBytes = Buffer.byteLength(JSON.stringify(planned), "utf8")
  assert.ok(planBytes < 65_536, `the largest schema-valid preview plan is ${planBytes} bytes`)
  const refusal = await refusalOf(() =>
    preview(runtime, "plan_transcription", { model: "openai/whisper-large-v3", audio_base64: "A".repeat(44_001), format: "wav" }),
  )
  assert.equal(refusal.code, "INPUT_INVALID")
  assert.match(refusal.message, /over 44000/)
})
