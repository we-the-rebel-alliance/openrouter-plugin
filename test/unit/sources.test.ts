/**
 * The free snapshot sources: models, providers, keys, presets and batches.
 *
 * Each handler reads one declared free OpenRouter MCP tool through the alias's own executor and answers the contract's
 * snapshot envelope with the declared output, never a vendor secret, and bounded to 64 KB.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { checkOutput } from "@we-the-rebel-alliance/plugin-contract/outputs"
import { RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"
import { run, runtimeFor, type TestRuntime } from "../support/handlers.ts"

interface ProviderFixture {
  readonly models: readonly Record<string, unknown>[]
  readonly providers: readonly Record<string, unknown>[]
  readonly key: Record<string, unknown>
  readonly presets: readonly Record<string, unknown>[]
  readonly batches: readonly Record<string, unknown>[]
}

const fixture = JSON.parse(readFileSync(new URL("../../fixtures/beta/fake-provider.json", import.meta.url), "utf8")) as ProviderFixture

interface TableAnswer {
  readonly account: string
  readonly data: {
    readonly columns: readonly { readonly key: string; readonly label?: string }[]
    readonly rows: readonly Record<string, string | number | boolean | null>[]
    readonly truncated?: boolean
    readonly rowCount?: number
    readonly notice?: string
  }
  readonly asOf: string
  readonly trust: string
}

interface ListAnswer {
  readonly account: string
  readonly data: {
    readonly items: readonly { readonly id: string; readonly text: string; readonly note?: string }[]
    readonly editable: boolean
  }
  readonly asOf: string
  readonly trust: string
}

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

function seed(runtime: TestRuntime, tool: string, output: unknown): void {
  runtime.fake.answers.set(tool, { output })
}

test("models, providers and batches read their one free tool into a bounded table snapshot", async () => {
  const runtime = runtimeFor()
  seed(runtime, "list-models", { data: fixture.models })
  seed(runtime, "list-providers", { data: fixture.providers })
  seed(runtime, "list-batches", { data: fixture.batches })

  const models = (await run(runtime, "models", { source: "models" }, "work")) as TableAnswer
  assert.deepEqual(models.data.columns.map((column) => column.key), [
    "id",
    "name",
    "context_length",
    "prompt_usd_per_token",
    "completion_usd_per_token",
    "output_modalities",
  ])
  assert.equal(models.data.rows.length, fixture.models.length)
  assert.equal(models.data.rows[0]?.id, "synthetic/atlas-1")
  assert.equal(models.data.rows[0]?.prompt_usd_per_token, "0.000001")
  assert.equal(models.data.rows[0]?.completion_usd_per_token, "0.000003")
  assert.equal(models.data.rows[0]?.output_modalities, "text, image")
  assert.equal(models.data.truncated, false)
  assert.equal(models.trust, "untrusted")
  assert.equal(models.account, "work")
  assert.equal(checkOutput("table", models.data).ok, true)

  const providers = (await run(runtime, "providers", { source: "providers" }, "work")) as TableAnswer
  assert.deepEqual(providers.data.columns.map((column) => column.key), ["provider", "name", "latency_ms", "uptime_percent"])
  assert.equal(providers.data.rows[0]?.provider, "harbour-fast")
  assert.equal(providers.data.rows[0]?.latency_ms, 420)
  assert.equal(providers.data.rows[0]?.uptime_percent, 99.9)
  assert.equal(checkOutput("table", providers.data).ok, true)

  const batches = (await run(runtime, "batches", { source: "batches" }, "work")) as TableAnswer
  assert.deepEqual(batches.data.columns.map((column) => column.key), [
    "id",
    "status",
    "endpoint",
    "model",
    "created_at",
    "completed_at",
  ])
  assert.equal(batches.data.rows.length, 2)
  assert.equal(batches.data.rows[0]?.id, "batch_synthetic_1")
  assert.equal(batches.data.rows[0]?.status, "completed")
  assert.equal(batches.data.rows[0]?.model, "synthetic/atlas-1")
  assert.equal(batches.data.rows[1]?.completed_at, null)
  assert.equal(checkOutput("table", batches.data).ok, true)

  assert.deepEqual(runtime.fake.calls.map((call) => [call.account, call.tool, call.input]), [
    ["work", "list-models", {}],
    ["work", "list-providers", {}],
    ["work", "list-batches", {}],
  ])
})

test("keys reads only non-secret current-key metadata and never copies a hash or secret", async () => {
  const runtime = runtimeFor()
  seed(runtime, "get-current-key", {
    data: {
      ...fixture.key,
      hash: "synthetic-hash-should-not-appear",
      secret: ["synthetic", "hidden", "value"].join("-"),
      creator_user_id: "synthetic-user-should-not-appear",
    },
  })
  const answer = (await run(runtime, "keys", { source: "keys" }, "personal")) as TableAnswer
  assert.deepEqual(answer.data.columns.map((column) => column.key), [
    "label",
    "limit_usd",
    "limit_remaining_usd",
    "usage_usd",
    "limit_reset",
    "is_free_tier",
  ])
  assert.equal(answer.data.rows.length, 1)
  assert.deepEqual(answer.data.rows[0], {
    label: "synthetic work key",
    limit_usd: 100,
    limit_remaining_usd: 50,
    usage_usd: 50,
    limit_reset: "monthly",
    is_free_tier: false,
  })
  const serialized = JSON.stringify(answer)
  for (const forbidden of ["synthetic-hash", "synthetic-hidden", "synthetic-user"]) {
    assert.equal(serialized.includes(forbidden), false, forbidden)
  }
  assert.deepEqual(runtime.fake.calls.map((call) => [call.account, call.tool, call.input]), [["personal", "get-current-key", {}]])
  assert.equal(checkOutput("table", answer.data).ok, true)
})

test("presets answers the list output capped at 50 items and never editable", async () => {
  const runtime = runtimeFor()
  const many = Array.from({ length: 60 }, (_, index) => ({
    slug: `preset-${index}`,
    name: `Preset ${index}`,
    description: `Preset number ${index} with a bounded description.`,
  }))
  seed(runtime, "list-presets", { data: many })
  const answer = (await run(runtime, "presets", { source: "presets" }, "work")) as ListAnswer
  assert.equal(answer.data.items.length, 50)
  assert.equal(answer.data.editable, false)
  assert.deepEqual(answer.data.items[0], {
    id: "preset-0",
    text: "Preset 0",
    note: "Preset number 0 with a bounded description.",
  })
  assert.equal(answer.data.items[49]?.id, "preset-49")
  assert.equal(answer.trust, "untrusted")
  assert.equal(checkOutput("list", answer.data).ok, true)
  assert.equal(Buffer.byteLength(JSON.stringify(answer), "utf8") <= 65_536, true)
})

test("a large catalogue is cut to the 64 KB bound with truncated, rowCount and an honest notice", async () => {
  const runtime = runtimeFor()
  const huge = Array.from({ length: 2000 }, (_, index) => ({
    id: `synthetic/model-${String(index).padStart(4, "0")}`,
    name: `Synthetic model ${index} with a long display name for the bound test`,
    context_length: 128_000,
    pricing: { prompt: "0.000001", completion: "0.000003" },
    output_modalities: ["text", "image", "audio"],
  }))
  seed(runtime, "list-models", { data: huge })
  const answer = (await run(runtime, "models", { source: "models" }, "work")) as TableAnswer
  const bytes = Buffer.byteLength(JSON.stringify(answer), "utf8")
  assert.ok(bytes <= 65_536, `${bytes} bytes`)
  assert.equal(answer.data.truncated, true)
  assert.equal(answer.data.rowCount, 2000)
  assert.ok((answer.data.rows.length ?? 0) > 0 && answer.data.rows.length < 2000)
  assert.match(answer.data.notice ?? "", /Showing \d+ of 2000 models; the table is bounded to 65536 bytes\./)
  assert.equal(checkOutput("table", answer.data).ok, true)
})

test("a missing vendor list or metadata object is UNAVAILABLE, and a wrong source is SOURCE_UNKNOWN", async () => {
  const runtime = runtimeFor()
  seed(runtime, "list-models", {})
  const missingList = await refusalOf(() => run(runtime, "models", { source: "models" }, "work"))
  assert.equal(missingList.code, "UNAVAILABLE")
  assert.match(missingList.message, /list-models answered no model list/)
  seed(runtime, "get-current-key", { data: {} })
  const missingKey = await refusalOf(() => run(runtime, "keys", { source: "keys" }, "work"))
  assert.equal(missingKey.code, "UNAVAILABLE")
  assert.match(missingKey.message, /get-current-key answered no key metadata/)
  const wrong = await refusalOf(() => run(runtime, "models", { source: "providers" }, "work"))
  assert.equal(wrong.code, "SOURCE_UNKNOWN")
  const wrongCredits = await refusalOf(() => run(runtime, "credits", { source: "models" }, "work"))
  assert.equal(wrongCredits.code, "SOURCE_UNKNOWN")
})
