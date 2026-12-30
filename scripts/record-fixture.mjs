// Rewrites fixtures/conformance.json from the plugin's own two-alias runtime.
//
//   npm run fixtures
//
// There is no signed-in OpenRouter account on the recording machine, so this is a synthetic recording: the plugin's real
// manifest, account wiring and handler table, two aliases, OpenCode's own MCP list faked at its documented boundary, and
// a fake vendor server that records the exact tool input each commit sends. Every snapshot source records its own read
// and probe. It never claims a live OpenRouter capture.
//
// Every action records its preview and its commit, so the kit sees what each answers and the person confirms. The grant
// cases are signed test data, not a credential: a fresh Ed25519 key pair is made for the recording, only its public key
// is written, and the private one is dropped. `accounts.cursors` stays empty because the plugin declares no events
// source, so there is no honest cross-account cursor case to record.
import { generateKeyPairSync } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { accountsOf, resolveAccount } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { signGrant } from "@we-the-rebel-alliance/plugin-contract/grant"
import { manifest, packageName } from "../src/manifest.ts"
import { commit, run, runtimeFor, OPTIONS } from "../test/support/handlers.ts"

/** A fixed clock keeps the synthetic recording reproducible byte for byte. */
Date.now = () => 1_800_000_000_000

const plan = accountsOf(manifest, OPTIONS)
if (!plan.ok) throw new Error(plan.problems.join("; "))
const aliases = plan.value.accounts.map((account) => account.alias)

const required = resolveAccount(plan.value.accounts, {})
if (required.ok || required.code !== "ACCOUNT_REQUIRED") throw new Error("two aliases and no account must answer ACCOUNT_REQUIRED")
const unknown = resolveAccount(plan.value.accounts, { account: "nobodyhere" })
if (unknown.ok || unknown.code !== "ACCOUNT_UNKNOWN") throw new Error("an alias the plugin does not serve must answer ACCOUNT_UNKNOWN")

/** The instant the grants are judged at, and the window they live in. */
const NOW = 1_800_000_000
const MANIFEST_HASH = `sha256:${"a".repeat(64)}`

/** The two answers every recorded grant case is signed for: the act and its commit capability. */
const GRANTED_ACTION = "openrouter.image"
const GRANTED_CAPABILITY = "openrouter.commit_image"

/**
 * The committed grants section, or a fresh one when there is none. A grant is signed by a private key this repository
 * never keeps, so a re-signed token would change on every run: once recorded, the section is kept as it is, and a unit
 * test proves each case still verifies or is refused as recorded.
 */
function heldGrants() {
  try {
    const held = JSON.parse(readFileSync("fixtures/conformance.json", "utf8")).grants
    return held !== undefined && Array.isArray(held.cases) ? held : undefined
  } catch {
    return undefined
  }
}

/** A host key and the five grant cases #40 names: one that verifies and the four refusals. */
function grantCases() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const publicPem = publicKey.export({ type: "spki", format: "pem" })
  const input = { model: "openai/gpt-5-mini", prompt: "A lighthouse at dusk." }
  const base = {
    key: privateKey,
    kid: "host_2026_12",
    audience: packageName,
    consumer: "consumer:fixture",
    capability: GRANTED_CAPABILITY,
    account: "work",
    act: GRANTED_ACTION,
    manifest: MANIFEST_HASH,
    cfm: true,
  }
  const request = {
    act: GRANTED_ACTION,
    actions: { [GRANTED_ACTION]: "required" },
    audience: packageName,
    consumer: "consumer:fixture",
    capability: GRANTED_CAPABILITY,
    account: "work",
    scope: {},
    manifest: MANIFEST_HASH,
    now: NOW,
  }
  const token = signGrant({ ...base, input, iat: NOW - 5, exp: NOW + 55, jti: "openrouter_image_valid_1" })
  return {
    publicKey: publicPem,
    cases: [
      { name: "valid", token, input, request, store: { used: [] }, expect: { ok: true } },
      {
        name: "wrong audience",
        token: signGrant({ ...base, audience: "@we-the-rebel-alliance/other-plugin", input, iat: NOW - 5, exp: NOW + 55, jti: "openrouter_image_wrong_aud_1" }),
        input,
        request,
        store: { used: [] },
        expect: { ok: false, code: "GRANT_AUDIENCE_MISMATCH" },
      },
      { name: "replayed", token, input, request, store: { used: ["openrouter_image_valid_1"] }, expect: { ok: false, code: "GRANT_REPLAYED" } },
      {
        name: "expired",
        token: signGrant({ ...base, input, iat: NOW - 120, exp: NOW - 60, jti: "openrouter_image_expired_1" }),
        input,
        request,
        store: { used: [] },
        expect: { ok: false, code: "GRANT_EXPIRED" },
      },
      {
        name: "digest mismatch",
        token: signGrant({ ...base, input: { model: "openai/gpt-5-mini", prompt: "Another prompt." }, iat: NOW - 5, exp: NOW + 55, jti: "openrouter_image_digest_1" }),
        input,
        request,
        store: { used: [] },
        expect: { ok: false, code: "GRANT_DIGEST_MISMATCH" },
      },
    ],
  }
}

/** The preview fields §8 defines, as the fixture records them. `account` stays in the plan and out of the recording. */
function previewOf(answer) {
  return Object.fromEntries(
    Object.entries({
      output: answer.output,
      reaches: answer.reaches,
      changes: answer.changes,
      cost: answer.cost,
      trust: answer.trust,
    }).filter(([, value]) => value !== undefined),
  )
}

/** One preview and its commit, as the fixture records an action. */
const actionCase = (id, preview, committed) => ({ id, preview: { answer: previewOf(preview) }, commit: { answer: committed } })

/**
 * The input each action's preview is recorded with, keyed by its preview method, so the kit's replay and the fixture's
 * own cases send the same plan. Every value is invented and every id is an example.
 */
const INPUTS = {
  plan_image: { model: "openai/gpt-5-mini", prompt: "A lighthouse at dusk, watercolour.", aspect_ratio: "16:9", resolution: "1K" },
  plan_speech: { model: "mistralai/voxtral-mini-tts-2603", input: "The build is green.", voice: "eleven-alloy" },
  plan_video: { model: "google/veo-3", prompt: "Slow pan over a harbour at dawn.", duration: 8, aspect_ratio: "16:9" },
  plan_transcription: { model: "openai/whisper-large-v3", audio_base64: "QUJD", format: "wav", language: "en", timestamps: "segment" },
  plan_message: { model: "openai/gpt-5-mini", message: "Summarise the release note.", system: "You are terse.", max_tokens: 256 },
  plan_batch: {
    endpoint: "/v1/chat/completions",
    model: "openai/gpt-5-mini",
    requests: [{ custom_id: "req_1", body: { messages: [{ role: "user", content: "Hello" }], max_tokens: 64 } }],
  },
  plan_decision: {
    model: "typesafe/jev-1.13",
    state: "The build is green.",
    questions: { release: { type: "noul", instructions: "Should this release ship?", criteria: { true: "Green", false: "Not green" } } },
  },
}

const providerFixture = JSON.parse(readFileSync("fixtures/beta/fake-provider.json", "utf8"))

/** The answers the fake vendor gives each tool, so a commit answers what its own tool reports and each snapshot reads the synthetic catalogue and account metadata. */
const ANSWERS = {
  "generate-image": { data: { id: "gen-img-fixture-1", generation_id: "gen-img-fixture-1", total_cost: "0.01" } },
  "generate-speech": { data: { id: "gen-audio-fixture-1", generation_id: "gen-audio-fixture-1", total_cost: "0.01" } },
  "generate-video": { data: { id: "gen-vid-fixture-1", job_id: "gen-vid-fixture-1", status: "pending", generation_id: "gen-vid-fixture-1", total_cost: "0.01" } },
  "transcribe-audio": { data: { text: "A short fixture transcript.", id: "gen-stt-fixture-1", language: "en", total_cost: "0.01" } },
  "send-message": { data: { id: "gen-chat-fixture-1", generation_id: "gen-chat-fixture-1", total_cost: "0.01" } },
  "send-batch": { data: { id: "batch_fixture_1", status: "validating", total_cost: "0.01" } },
  "send-decision": { data: { id: "gen-decision-fixture-1", answers: { release: { answer: true } }, total_cost: "0.01" } },
  "get-credits": { data: { total_credits: 20, total_usage: 7.5 } },
  "list-models": { data: providerFixture.models },
  "list-providers": { data: providerFixture.providers },
  "get-current-key": { data: providerFixture.key },
  "list-presets": { data: providerFixture.presets },
  "list-batches": { data: providerFixture.batches },
}

// Drive probe and status through the real handler table, so a recording cannot describe an answer the plugin does not
// give.
const runtime = runtimeFor()
for (const [tool, answer] of Object.entries(ANSWERS)) runtime.fake.answers.set(tool, { output: answer })
const status = await run(runtime, "status", {})
if (status.state !== "ready") throw new Error(`the synthetic runtime must record a ready status, not ${status.state}`)

// Every source snapshot and its probe, keyed by the source id.
const sources = {}
for (const source of manifest.sources) {
  const input = source.input ?? {}
  const account = "work"
  const answer = await run(runtime, source.method, { ...input }, account)
  const probe = await run(runtime, "probe", { ...input }, account)
  sources[source.id] = {
    snapshot: { input: { ...input, account }, answer },
    probe: { input: { ...input, account }, answer: probe },
  }
}

// Every action: its preview, then its commit with the plan the preview answered, so the kit sees both answers.
const actions = []
const inputs = {}
for (const action of manifest.actions) {
  inputs[action.preview] = INPUTS[action.preview]
  const preview = await run(runtime, action.preview, INPUTS[action.preview], "work")
  const committed = await commit(runtime, action.preview, action.commit, INPUTS[action.preview], "work")
  actions.push(actionCase(action.id, preview, committed))
}

// The one bus event a commit emits: `changed`, for the credits source the action applies to.
const emitted = new Set()
if (actions.length > 0) emitted.add("changed")

const fixture = {
  $comment:
    "Recorded from the plugin's own two-alias runtime against a fake vendor server: OpenCode's MCP list and its tool " +
    `executors are faked at their documented boundaries, and no live OpenRouter account was available. accounts.real: true makes T1 run the two-account cases against the real ${manifest.plugin.host.opencode} ` +
    "host (plugin-contract docs/conformance.md), not a live provider recording. Every action records its preview and " +
    "its commit, and every commit sends the exact vendor input the preview kept. Every snapshot source records its own " +
    "read and probe. accounts.cursors is empty because the plugin declares no events source, so there is no honest " +
    "cross-account cursor case to record.",
  plugin: packageName,
  namespace: manifest.plugin.summary,
  accounts: {
    real: true,
    aliases,
    required: { method: "probe", code: "ACCOUNT_REQUIRED" },
    unknown: { method: "probe", account: "nobodyhere", code: "ACCOUNT_UNKNOWN" },
    cursors: [],
  },
  sources,
  events: {
    emitted: [...emitted],
    status,
  },
  actions,
  grants: heldGrants() ?? grantCases(),
  rpc: { inputs },
}

mkdirSync("fixtures", { recursive: true })
writeFileSync("fixtures/conformance.json", `${JSON.stringify(fixture, null, 2)}\n`)
console.log(
  `recorded fixtures/conformance.json for ${packageName}: ${actions.length} actions, ${manifest.sources.length} snapshot ` +
    `sources with probes, status ${status.state}`,
)
