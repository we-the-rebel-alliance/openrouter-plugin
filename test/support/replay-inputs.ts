/** The one valid synthetic input for each of the seven paid previews, shared by the release probes. */
export const PROBE_INPUTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  plan_image: { model: "synthetic/atlas-1", prompt: "A lighthouse at dusk.", aspect_ratio: "16:9", resolution: "1K" },
  plan_speech: { model: "synthetic/tide-speech", input: "The build is green.", voice: "alloy", instructions: "Calm.", response_format: "mp3", speed: 1 },
  plan_video: {
    model: "synthetic/atlas-1",
    prompt: "A harbour at dawn.",
    duration: 8,
    aspect_ratio: "16:9",
    generate_audio: true,
    seed: 7,
  },
  plan_transcription: {
    model: "synthetic/atlas-1",
    audio_base64: "QUJD",
    format: "wav",
    language: "en",
    timestamps: "segment",
    diarize: true,
  },
  plan_message: {
    model: "synthetic/atlas-1",
    message: "Summarise the note.",
    system: "You are terse.",
    reasoning_effort: "low",
    max_tokens: 512,
  },
  plan_batch: {
    endpoint: "/v1/chat/completions",
    model: "synthetic/atlas-1",
    requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 128 } }],
    provider_only: ["harbour-cheap"],
  },
  plan_decision: {
    model: "synthetic/atlas-1",
    state: "The build is green.",
    questions: { ship: { type: "noul", instructions: "Should this ship?", criteria: { true: "Green", false: "Not green" } } },
  },
}
