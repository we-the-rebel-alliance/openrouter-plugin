/**
 * OpenRouter's answers, read from OpenCode's own MCP tool result.
 *
 * The vendor's server owns the protocol. This module reads the JSON it returns: a structured `output`, the JSON text of
 * a text content part, or the result itself when the host already structured it. Nothing here throws a host error, and
 * an answer this module cannot read is `undefined`, which each caller turns into a contract refusal. A credential is
 * never copied: only the fields a caller names are read out.
 */

/** A plain JSON object, and nothing else. */
export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** One non-empty string, trimmed, or undefined. */
export const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined

/** The JSON object an MCP result carries, from its structured output or its JSON text parts. */
export function answerObject(value: unknown): Record<string, unknown> | undefined {
  if (!record(value)) return undefined
  for (const key of ["output", "structuredContent", "result"]) {
    const found = answerObject(value[key])
    if (found !== undefined) return found
  }
  const content = value.content
  const parts = typeof content === "string" ? [content] : Array.isArray(content) ? textParts(content) : []
  for (const part of parts) {
    try {
      const parsed: unknown = JSON.parse(part)
      if (record(parsed)) return parsed
    } catch {
      // A plain text result carries no JSON object; the caller reads it as text instead.
    }
  }
  return value
}

/** The text parts of a content list, in their order. */
function textParts(content: readonly unknown[]): readonly string[] {
  return content.flatMap((part) => (record(part) && part.type === "text" ? (text(part.text) ?? []) : []))
}

/**
 * The text an answer carries, from a string output, a structured object, or its text parts, or undefined.
 *
 * OpenCode's MCP executor answers either `content` parts or a structured `output` object (`structuredContent`). A
 * structured object is read by its own fields: `text` for a transcript, `answers` for a decision, and a nested `data`
 * object's `text` when the vendor wraps it. A text part that holds a JSON object contributes its own `text` field.
 */
export function answerText(value: unknown): string | undefined {
  if (!record(value)) return undefined
  const output = value.output
  if (typeof output === "string" && output !== "") return output
  if (record(output)) {
    const structured = structuredText(output)
    if (structured !== undefined) return structured
  }
  const content = value.content
  const parts = typeof content === "string" ? [content] : Array.isArray(content) ? textParts(content) : []
  if (parts.length === 0) return undefined
  const joined = parts.map(innerText).join("\n")
  return joined.trim() === "" ? undefined : joined
}

/**
 * The text a structured answer object carries, read by the vendor's own field names, or undefined.
 *
 * `send-decision` answers an `answers` map, so the map is serialised rather than dropped: a decision's answer is what
 * the question asked for, and losing it would answer `undefined` for a paid call that succeeded.
 */
function structuredText(output: Record<string, unknown>): string | undefined {
  const direct = text(output.text) ?? text(output.transcript)
  if (direct !== undefined) return direct
  const answers = output.answers
  if (record(answers) && Object.keys(answers).length > 0) return JSON.stringify(answers)
  const data = record(output.data) ? (output.data as Record<string, unknown>) : undefined
  if (data === undefined) return undefined
  const nested = text(data.text) ?? text(data.transcript)
  if (nested !== undefined) return nested
  const nestedAnswers = data.answers
  if (record(nestedAnswers) && Object.keys(nestedAnswers).length > 0) return JSON.stringify(nestedAnswers)
  return undefined
}

/** One text part: its own text, or the `text` field of the JSON object it carries. */
function innerText(part: string): string {
  const trimmed = part.trim()
  if (!trimmed.startsWith("{")) return part
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (record(parsed)) {
      const inner = text(parsed.text)
      if (inner !== undefined) return inner
      const data = record(parsed.data) ? (parsed.data as Record<string, unknown>) : undefined
      const found = data === undefined ? undefined : text(data.text)
      if (found !== undefined) return found
    }
  } catch {
    // Not JSON, so the part is its own text.
  }
  return part
}

/** The `data` object an answer carries, such as `get-credits`'s balance, or undefined. */
export function answerData(value: unknown): Record<string, unknown> | undefined {
  const found = answerObject(value)
  return found === undefined ? undefined : record(found.data) ? (found.data as Record<string, unknown>) : found
}

/** A finite number, or undefined. */
export const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

/** The first readable string among `keys`, cut to `max` characters, from the answer or its `data`. */
export function stringAt(answer: unknown, keys: readonly string[], max: number): string | undefined {
  const levels = [answerObject(answer), answerData(answer)].filter((level): level is Record<string, unknown> => level !== undefined)
  for (const level of levels) {
    for (const key of keys) {
      const found = text(level[key])
      if (found !== undefined) return found.length <= max ? found : found.slice(0, max)
    }
  }
  return undefined
}

/** One https link returned by a vendor tool, with the field path where it appeared. */
interface MediaLink {
  readonly field: string
  readonly url: string
}

/** One file, image, audio or resource part returned by a vendor tool, with its field path. */
interface MediaPart {
  readonly field: string
  readonly part: Record<string, unknown>
}

/** Media links, structured file/image parts, and any 24-hour validity note found in a tool result. */
interface ExtractedMedia {
  readonly links: readonly MediaLink[]
  readonly parts: readonly MediaPart[]
  readonly note?: string
}

const PART_TYPES = new Set(["file", "image", "audio", "resource", "resource_link"])
const PART_KEYS = new Set(["file", "image", "audio"])
const URL_IN_TEXT = /https:\/\/[^\s"'<>)\]]+/giu
const VALID_24H_TEXT = /\b24[\s-]*(?:hours?|hrs?|h)\b/iu
const VALID_24H_CONTEXT = /\b(?:valid|expir\w*|avail\w*|keep|kept|delet\w*|link|url|ttl|lasts?|good for)\b/iu
const TTL_KEYS = new Set(["expires_in", "ttl", "ttl_seconds", "validity_seconds"])
const DAY_SECONDS = 86_400
const MEDIA_MAX_DEPTH = 8
const MEDIA_MAX_LINKS = 20
const MEDIA_MAX_PARTS = 20
const MEDIA_MAX_URL = 4096

/** Strip trailing sentence punctuation that is not part of a URL in prose text. */
function cleanUrl(raw: string): string {
  return raw.replace(/[.,;:!?]+$/u, "")
}

/**
 * Walk a tool answer to collect every https link (regardless of field name), every `file`, `image`, `audio`,
 * `resource` or `resource_link` part, and whether the service states the link is valid for 24 hours.
 */
export function mediaFromAnswer(answer: unknown): ExtractedMedia {
  const links: MediaLink[] = []
  const seenUrls = new Set<string>()
  const parts: MediaPart[] = []
  const seenParts = new WeakSet<object>()
  const visited = new WeakSet<object>()
  let mentions24h = false

  function addLink(field: string, raw: string): void {
    const url = cleanUrl(raw.trim())
    if (!url.startsWith("https://") || url.length > MEDIA_MAX_URL || seenUrls.has(url) || links.length >= MEDIA_MAX_LINKS) return
    seenUrls.add(url)
    links.push({ field, url })
  }

  function addPart(field: string, part: Record<string, unknown>): void {
    if (seenParts.has(part) || parts.length >= MEDIA_MAX_PARTS) return
    seenParts.add(part)
    parts.push({ field, part })
  }

  function inspectString(field: string, value: string): void {
    const trimmed = value.trim()
    if (trimmed === "") return
    if (VALID_24H_TEXT.test(trimmed) && VALID_24H_CONTEXT.test(trimmed)) mentions24h = true
    if (/^https:\/\/\S+$/iu.test(trimmed)) {
      addLink(field, trimmed)
      return
    }
    if (trimmed.includes("https://")) {
      for (const match of trimmed.matchAll(URL_IN_TEXT)) addLink(field, match[0])
    }
  }

  function walk(value: unknown, field: string, depth: number): void {
    if (depth > MEDIA_MAX_DEPTH || value === null || value === undefined) return
    if (typeof value === "string") {
      inspectString(field, value)
      return
    }
    if (typeof value !== "object") return
    if (visited.has(value)) return
    visited.add(value)
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        walk(value[index], `${field}[${index}]`, depth + 1)
      }
      return
    }
    const obj = value as Record<string, unknown>
    if (typeof obj.type === "string" && PART_TYPES.has(obj.type)) {
      addPart(field, obj)
    }
    for (const [key, entry] of Object.entries(obj)) {
      const next = field === "" ? key : `${field}.${key}`
      if (TTL_KEYS.has(key) && entry === DAY_SECONDS) mentions24h = true
      if (typeof entry === "string" && key === "text") {
        const trimmed = entry.trim()
        if (trimmed.startsWith("{")) {
          try {
            const parsed: unknown = JSON.parse(trimmed)
            if (record(parsed)) {
              walk(parsed, next, depth + 1)
              continue
            }
          } catch {
            // Plain text that starts with `{`; inspect it as text below.
          }
        }
      }
      if (PART_KEYS.has(key) && record(entry)) {
        addPart(next, entry)
      }
      walk(entry, next, depth + 1)
    }
  }

  const structured = answerObject(answer)
  if (structured !== undefined && structured !== answer) walk(structured, "", 0)
  walk(answer, "", 0)

  return {
    links,
    parts,
    ...(mentions24h ? { note: "The returned link is valid for 24 hours." } : {}),
  }
}
