/**
 * The free catalogue and account-metadata snapshots: models, providers, keys, presets and batches.
 *
 * Each reads one free OpenRouter MCP tool through the alias's own executor and answers the contract's snapshot envelope
 * `{ account, data, asOf, trust }`. Tables are bounded to the contract's 500-row and 64 KB limits, with `truncated`,
 * `rowCount` and a `notice` when the bound cuts rows; `openrouter.presets` is the bounded `list` output of at most 50
 * items. No vendor answer is trusted as an instruction, and no key secret or hash is copied into an answer.
 */
import { TRUST } from "@we-the-rebel-alliance/plugin-contract/events"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { outputValidator } from "@we-the-rebel-alliance/plugin-contract/outputs"
import { refusal, RegisterError, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { answerData, answerObject, number, record, text } from "../provider/answer.ts"
import { ToolError } from "../provider/errors.ts"
import type { HandlerRuntime } from "./index.ts"
import { sourceOf } from "./shared.ts"

/** One registry output's JSON schema, or a setup failure when the contract lacks it. */
function outputSchemaOf(name: "table" | "list"): JsonSchema {
  const schema = outputValidator(name)?.jsonSchema()
  if (schema === undefined) throw new Error(`the contract has no ${name} output`)
  return schema
}

const TABLE_DATA = outputSchemaOf("table")
const LIST_DATA = outputSchemaOf("list")

/** The most bytes one snapshot answer may take, as every source declares. */
const MAX_BYTES = 65_536
/** The contract's table row and cell bounds. */
const TABLE_ROWS = 500
const CELL_MAX = 4096
/** The contract's list bounds. */
const LIST_ITEMS = 50
const LIST_ID = 128
const LIST_TEXT = 200

/** One table column: a stable key and the short label a person reads. */
interface Column {
  readonly key: string
  readonly label: string
}

/** One table cell: a scalar the registry table accepts, never undefined. */
type Cell = string | number | boolean | null

/** One snapshot envelope around the declared output schema. */
function snapshotOf(data: JsonSchema): JsonSchema {
  return {
    type: "object",
    properties: {
      account: { type: "string", minLength: 1 },
      data,
      asOf: { type: "string" },
      trust: { type: "string", const: TRUST },
    },
    required: ["account", "data", "asOf", "trust"],
    additionalProperties: false,
  }
}

/** The input every snapshot method takes: the one source it reads. */
function inputOf(description: string): JsonSchema {
  return {
    type: "object",
    properties: { source: { type: "string", description } },
    additionalProperties: false,
  }
}

/** At most `max` characters, never splitting a surrogate pair. */
function clip(value: string, max: number): string {
  if (value.length <= max) return value
  const code = value.charCodeAt(max - 1)
  return value.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max)
}

/** One non-empty string from the first matching key, clipped to `max`. */
function firstString(value: Record<string, unknown>, keys: readonly string[], max: number): string | undefined {
  for (const key of keys) {
    const found = text(value[key])
    if (found !== undefined) return clip(found, max)
  }
  return undefined
}

/** One finite number from the first matching key, or null. */
function firstNumber(value: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const found = number(value[key])
    if (found !== undefined) return found
  }
  return null
}

/** One boolean from the first matching key, or null. */
function firstBoolean(value: Record<string, unknown>, keys: readonly string[]): boolean | null {
  for (const key of keys) {
    const found = value[key]
    if (typeof found === "boolean") return found
  }
  return null
}

/** One cell from the first matching key: a finite number, a short string, a boolean or null. */
function firstCell(value: Record<string, unknown>, keys: readonly string[]): Cell {
  for (const key of keys) {
    const found = value[key]
    if (typeof found === "number" && Number.isFinite(found)) return found
    if (typeof found === "boolean") return found
    const asText = text(found)
    if (asText !== undefined) return clip(asText, CELL_MAX)
  }
  return null
}

/** An array answer from the tool's top-level keys, its `data` object, or a nested result object. */
function answerList(answer: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  const find = (value: unknown): readonly unknown[] | undefined => {
    if (Array.isArray(value)) return value
    if (!record(value)) return undefined
    for (const key of keys) {
      if (Array.isArray(value[key])) return value[key] as readonly unknown[]
    }
    for (const key of ["data", "result"]) {
      const found = find(value[key])
      if (found !== undefined) return found
    }
    return undefined
  }
  return find(answerObject(answer))
}

/** The snapshot's `asOf`, read from the injected clock so tests and the fixture stay fixed. */
function asOfOf(now: () => number): string {
  return new Date(now()).toISOString()
}

/** One table snapshot, bounded by the contract's row and byte limits with an honest truncation notice. */
function tableSnapshot(
  account: string,
  asOf: string,
  sourceId: string,
  columns: readonly Column[],
  rows: readonly Record<string, Cell>[],
  total: number,
  noun: string,
): Record<string, unknown> {
  let kept = rows.slice(0, TABLE_ROWS)
  let truncated = kept.length < total
  let answer: Record<string, unknown> = tableAnswer(account, asOf, columns, kept, total, truncated, noun)
  while (Buffer.byteLength(JSON.stringify(answer), "utf8") > MAX_BYTES) {
    if (kept.length === 0) {
      throw new RegisterError(
        refusal("TOO_LARGE", `the ${sourceId} snapshot cannot fit inside its ${MAX_BYTES}-byte bound`, "Report it to the plugin's maintainers."),
      )
    }
    kept = kept.slice(0, -1)
    truncated = true
    answer = tableAnswer(account, asOf, columns, kept, total, truncated, noun)
  }
  return answer
}

/** One table answer at `rows`, with `truncated`, `rowCount` and a notice when the bound cut rows. */
function tableAnswer(
  account: string,
  asOf: string,
  columns: readonly Column[],
  rows: readonly Record<string, Cell>[],
  total: number,
  truncated: boolean,
  noun: string,
): Record<string, unknown> {
  const notice = truncated
    ? clip(`Showing ${rows.length} of ${total} ${noun}; the table is bounded to ${MAX_BYTES} bytes.`, 300)
    : undefined
  return {
    account,
    data: {
      columns: columns.map((column) => ({ key: column.key, label: column.label })),
      rows,
      truncated,
      rowCount: total,
      ...(notice === undefined ? {} : { notice }),
    },
    asOf,
    trust: TRUST,
  }
}

/** One list snapshot, capped to the registry's 50 items and the source's byte bound. */
function listSnapshot(
  account: string,
  asOf: string,
  items: readonly { readonly id: string; readonly text: string; readonly note?: string }[],
): Record<string, unknown> {
  let kept = items.slice(0, LIST_ITEMS)
  const build = () => ({
    account,
    data: { items: kept, editable: false },
    asOf,
    trust: TRUST,
  })
  let answer = build()
  while (Buffer.byteLength(JSON.stringify(answer), "utf8") > MAX_BYTES && kept.length > 0) {
    kept = kept.slice(0, -1)
    answer = build()
  }
  return answer
}

/** A missing vendor list or object becomes one contract refusal, never an empty snapshot. */
function missing(tool: string, what: string): ToolError {
  return new ToolError(
    "UNAVAILABLE",
    `OpenRouter's ${tool} answered no ${what}`,
    "Check the alias's sign-in with status, then try again.",
  )
}

/** A pricing entry as the exact vendor text or number, or null. */
function priceOf(pricing: unknown, key: string): Cell {
  if (!record(pricing)) return null
  const value = pricing[key]
  if (typeof value === "number" && Number.isFinite(value)) return value
  const asText = text(value)
  return asText === undefined ? null : clip(asText, CELL_MAX)
}

/** One model's output modalities, from the item or its architecture object. */
function modalitiesOf(item: Record<string, unknown>): Cell {
  const direct = item.output_modalities ?? item.outputModalities
  const architecture = record(item.architecture) ? item.architecture : undefined
  const nested = architecture?.output_modalities ?? architecture?.outputModalities
  const value = direct ?? nested
  if (!Array.isArray(value)) return firstCell(item, ["modality"])
  const list = value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
  return list.length === 0 ? null : clip(list.join(", "), CELL_MAX)
}

/** What every snapshot handler needs: the runtime and the clock its `asOf` reads. */
interface SourceDeps {
  readonly runtime: HandlerRuntime
  readonly now: () => number
}

const MODELS_COLUMNS: readonly Column[] = [
  { key: "id", label: "Model" },
  { key: "name", label: "Name" },
  { key: "context_length", label: "Context length" },
  { key: "prompt_usd_per_token", label: "Prompt USD/token" },
  { key: "completion_usd_per_token", label: "Completion USD/token" },
  { key: "output_modalities", label: "Output modalities" },
]

const PROVIDERS_COLUMNS: readonly Column[] = [
  { key: "provider", label: "Provider" },
  { key: "name", label: "Name" },
  { key: "latency_ms", label: "Latency (ms)" },
  { key: "uptime_percent", label: "Uptime (%)" },
]

const KEYS_COLUMNS: readonly Column[] = [
  { key: "label", label: "Key label" },
  { key: "limit_usd", label: "Limit (USD)" },
  { key: "limit_remaining_usd", label: "Remaining (USD)" },
  { key: "usage_usd", label: "Usage (USD)" },
  { key: "limit_reset", label: "Limit reset" },
  { key: "is_free_tier", label: "Free tier" },
]

const BATCHES_COLUMNS: readonly Column[] = [
  { key: "id", label: "Batch" },
  { key: "status", label: "Status" },
  { key: "endpoint", label: "Endpoint" },
  { key: "model", label: "Model" },
  { key: "created_at", label: "Created" },
  { key: "completed_at", label: "Completed" },
]

/** The five free snapshot handlers, keyed by method name. */
export function sourcesHandlers(deps: SourceDeps): Record<string, {
  readonly description: string
  readonly input: JsonSchema
  readonly output: JsonSchema
  run(input: Readonly<Record<string, unknown>>, call: MethodCall): Promise<unknown>
}> {
  const { runtime } = deps
  return {
    models: {
      description:
        "Read OpenRouter's public model catalogue as the contract's table snapshot: id, name, context length, raw prompt and completion USD/token prices and output modalities, bounded to 64 KB with truncated and notice when cut.",
      input: inputOf("The one source this method reads: models."),
      output: snapshotOf(TABLE_DATA),
      async run(input, call) {
        sourceOf(input, "models")
        const list = answerList(await runtime.tools.run(call, "list-models", {}), ["data", "models", "items", "results"])
        if (list === undefined) throw missing("list-models", "model list")
        const rows: Record<string, Cell>[] = []
        for (const entry of list.slice(0, TABLE_ROWS)) {
          if (!record(entry)) continue
          const id = firstString(entry, ["id", "model", "slug"], CELL_MAX)
          if (id === undefined) continue
          rows.push({
            id,
            name: firstString(entry, ["name", "id"], CELL_MAX) ?? id,
            context_length: firstNumber(entry, ["context_length", "contextLength"]),
            prompt_usd_per_token: priceOf(entry.pricing, "prompt"),
            completion_usd_per_token: priceOf(entry.pricing, "completion"),
            output_modalities: modalitiesOf(entry),
          })
        }
        return tableSnapshot(call.account, asOfOf(deps.now), "openrouter.models", MODELS_COLUMNS, rows, list.length, "models")
      },
    },
    providers: {
      description:
        "Read OpenRouter's public provider directory as the contract's table snapshot: provider id, name, latency in milliseconds and uptime percent, bounded to 64 KB with truncated and notice when cut.",
      input: inputOf("The one source this method reads: providers."),
      output: snapshotOf(TABLE_DATA),
      async run(input, call) {
        sourceOf(input, "providers")
        const list = answerList(await runtime.tools.run(call, "list-providers", {}), ["data", "providers", "items", "results"])
        if (list === undefined) throw missing("list-providers", "provider list")
        const rows: Record<string, Cell>[] = []
        for (const entry of list.slice(0, TABLE_ROWS)) {
          if (!record(entry)) continue
          const provider = firstString(entry, ["id", "provider", "slug"], CELL_MAX)
          if (provider === undefined) continue
          rows.push({
            provider,
            name: firstString(entry, ["name"], CELL_MAX) ?? null,
            latency_ms: firstCell(entry, ["latency_ms", "latencyMs"]),
            uptime_percent: firstNumber(entry, ["uptime_percent", "uptimePercent"]),
          })
        }
        return tableSnapshot(call.account, asOfOf(deps.now), "openrouter.providers", PROVIDERS_COLUMNS, rows, list.length, "providers")
      },
    },
    keys: {
      description:
        "Read the current OpenRouter API key's non-secret metadata as a one-row table snapshot: label, USD limit, remaining limit, usage, reset and free-tier flag. Never returns any key secret or hash.",
      input: inputOf("The one source this method reads: keys."),
      output: snapshotOf(TABLE_DATA),
      async run(input, call) {
        sourceOf(input, "keys")
        const answer = await runtime.tools.run(call, "get-current-key", {})
        const data = answerData(answer)
        if (data === undefined) throw missing("get-current-key", "key metadata")
        const source = record(data.key) ? data.key : data
        const known = ["label", "name", "limit", "limit_remaining", "usage", "limit_reset", "is_free_tier"]
        if (!known.some((key) => Object.hasOwn(source, key))) throw missing("get-current-key", "key metadata")
        const row: Record<string, Cell> = {
          label: firstString(source, ["label", "name"], CELL_MAX) ?? null,
          limit_usd: firstNumber(source, ["limit"]),
          limit_remaining_usd: firstNumber(source, ["limit_remaining"]),
          usage_usd: firstNumber(source, ["usage"]),
          limit_reset: firstCell(source, ["limit_reset"]),
          is_free_tier: firstBoolean(source, ["is_free_tier"]),
        }
        return tableSnapshot(call.account, asOfOf(deps.now), "openrouter.keys", KEYS_COLUMNS, [row], 1, "keys")
      },
    },
    presets: {
      description:
        "Read the account's saved OpenRouter presets as the contract's list snapshot: id, name and description up to 50 items, never editable, bounded to 64 KB. Read-only metadata; use list-presets for the live tool.",
      input: inputOf("The one source this method reads: presets."),
      output: snapshotOf(LIST_DATA),
      async run(input, call) {
        sourceOf(input, "presets")
        const list = answerList(await runtime.tools.run(call, "list-presets", {}), ["data", "presets", "items", "results"])
        if (list === undefined) throw missing("list-presets", "preset list")
        const items: { readonly id: string; readonly text: string; readonly note?: string }[] = []
        const seen = new Set<string>()
        for (const entry of list) {
          if (items.length >= LIST_ITEMS) break
          if (!record(entry)) continue
          const id = firstString(entry, ["id", "slug", "name"], LIST_ID)
          if (id === undefined || seen.has(id)) continue
          const label = firstString(entry, ["name", "display_name", "title", "description", "slug", "id"], LIST_TEXT) ?? id
          const description = firstString(entry, ["description", "note"], LIST_TEXT)
          const note = description === undefined || description === label ? undefined : description
          seen.add(id)
          items.push({ id, text: label, ...(note === undefined ? {} : { note }) })
        }
        return listSnapshot(call.account, asOfOf(deps.now), items)
      },
    },
    batches: {
      description:
        "Read the account's OpenRouter batches as the contract's table snapshot: batch id, status, endpoint, model and created/completed timestamps, bounded to 64 KB with truncated and notice when cut.",
      input: inputOf("The one source this method reads: batches."),
      output: snapshotOf(TABLE_DATA),
      async run(input, call) {
        sourceOf(input, "batches")
        const list = answerList(await runtime.tools.run(call, "list-batches", {}), ["data", "batches", "items", "results"])
        if (list === undefined) throw missing("list-batches", "batch list")
        const rows: Record<string, Cell>[] = []
        for (const entry of list.slice(0, TABLE_ROWS)) {
          if (!record(entry)) continue
          const id = firstString(entry, ["id"], CELL_MAX)
          if (id === undefined) continue
          rows.push({
            id,
            status: firstString(entry, ["status"], CELL_MAX) ?? null,
            endpoint: firstString(entry, ["endpoint"], CELL_MAX) ?? null,
            model: firstString(entry, ["model"], CELL_MAX) ?? null,
            created_at: firstCell(entry, ["created_at", "createdAt"]),
            completed_at: firstCell(entry, ["completed_at", "completedAt"]),
          })
        }
        return tableSnapshot(call.account, asOfOf(deps.now), "openrouter.batches", BATCHES_COLUMNS, rows, list.length, "batches")
      },
    },
  }
}
