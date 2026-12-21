/**
 * The input checks a preview and its commit share (contract §8).
 *
 * Every preview and every commit validates the same fields with the same functions: the preview on the person's own
 * input, and the commit on the request the plan kept. A value the vendor's schema refuses is therefore refused before a
 * plan exists, and a plan whose values were changed after the preview is refused rather than sent. Every refusal names
 * the field and says what to do, and nothing here silently trims a value into a different call from the one a person
 * confirmed.
 */
import { refusal, RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"

/** A refusal for an input this plugin will not pass to OpenRouter. */
export function invalid(what: string, next: string): RegisterError {
  return new RegisterError(refusal("INPUT_INVALID", what, next))
}

/** A plain JSON object, and nothing else. */
export const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** True when `value` holds a control character, which no vendor field accepts. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: a vendor field is plain text, and its control characters are what this refuses
const CONTROL = /[\u0000-\u001f\u007f]/

/** The keys a caller may pass, and nothing else: an unknown key is refused rather than dropped. */
export function onlyKeys(input: Readonly<Record<string, unknown>>, allowed: readonly string[]): void {
  const unknown = Object.keys(input).filter((key) => !allowed.includes(key))
  if (unknown.length === 0) return
  throw invalid(
    `the input carries ${unknown.join(", ")}, which this action does not take`,
    `Pass only ${allowed.join(", ")}.`,
  )
}

/** One required text field, trimmed, of 1 to `max` characters. */
export function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw invalid(`the ${field} is not text`, `Pass ${field} as text of 1 to ${max} characters.`)
  const found = value.trim()
  if (found === "") throw invalid(`the ${field} is empty`, `Pass ${field} as text of 1 to ${max} characters.`)
  if (found.length > max) throw invalid(`the ${field} is ${found.length} characters, over ${max}`, `Keep ${field} to ${max} characters or fewer.`)
  if (CONTROL.test(found)) throw invalid(`the ${field} holds a control character`, `Pass ${field} as one line of plain text.`)
  return found
}

/** An optional text field: absent is undefined, and a present but empty value is refused. */
export function optionalText(input: Readonly<Record<string, unknown>>, field: string, max: number): string | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  return requiredText(input[field], field, max)
}

/** One required model slug: no space, no control character, 1 to 200 characters. */
export function modelOf(value: unknown): string {
  const found = requiredText(value, "model", 200)
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(found)) {
    throw invalid(`the model ${JSON.stringify(found)} is not a model slug`, "Pass the slug list-models returns, such as openai/gpt-5-mini.")
  }
  return found
}

/** One required identifier of the vendor's own: no space, 1 to `max` characters. */
export function idOf(value: unknown, field: string, max: number): string {
  const found = requiredText(value, field, max)
  if (/\s/.test(found)) throw invalid(`the ${field} holds a space`, `Pass ${field} as one identifier, without a space.`)
  return found
}

/** One value out of a closed set, or a refusal naming the set. */
export function enumOf(value: unknown, field: string, values: readonly string[]): string {
  if (typeof value !== "string" || !values.includes(value)) {
    throw invalid(`the ${field} is ${JSON.stringify(value)}, which is not one of ${values.join(", ")}`, `Pass ${field} as ${values.join(", ")}.`)
  }
  return value
}

/** An optional field whose value is one of a closed set. */
export function optionalEnum(
  input: Readonly<Record<string, unknown>>,
  field: string,
  values: readonly string[],
): string | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  return enumOf(input[field], field, values)
}

/** One URL the vendor fetches: an https address, or a data URL, of 1 to 2048 characters. */
function urlOf(value: unknown, field: string): string {
  const found = requiredText(value, field, 2048)
  if (!/^(?:https:\/\/|data:)/.test(found)) {
    throw invalid(`the ${field} is not an https or data URL`, `Pass ${field} as an https address, or a data URL, of at most 2048 characters.`)
  }
  return found
}

/** An optional URL the vendor fetches. */
export function optionalUrl(input: Readonly<Record<string, unknown>>, field: string): string | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  return urlOf(input[field], field)
}

/** An optional boolean. */
export function optionalBool(input: Readonly<Record<string, unknown>>, field: string): boolean | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  const value = input[field]
  if (typeof value !== "boolean") throw invalid(`the ${field} is not true or false`, `Pass ${field} as true or false.`)
  return value
}

/** An optional whole number within a closed range. */
export function optionalInteger(
  input: Readonly<Record<string, unknown>>,
  field: string,
  min: number,
  max: number,
): number | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  const value = input[field]
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw invalid(`the ${field} is not a whole number`, `Pass ${field} as a whole number from ${min} to ${max}.`)
  if (value < min || value > max) throw invalid(`the ${field} is ${value}, outside ${min} to ${max}`, `Pass ${field} as a whole number from ${min} to ${max}.`)
  return value
}

/** An optional finite number greater than zero. */
export function optionalPositive(
  input: Readonly<Record<string, unknown>>,
  field: string,
): number | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  const value = input[field]
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw invalid(`the ${field} is not a number greater than zero`, `Pass ${field} as a number greater than zero.`)
  }
  return value
}

/** An optional list of 1 to `each` character strings, at most `max` of them, each of 1 to `each` characters. */
export function optionalTextList(
  input: Readonly<Record<string, unknown>>,
  field: string,
  max: number,
  each: number,
): string[] | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  const value = input[field]
  if (!Array.isArray(value) || value.length === 0) throw invalid(`the ${field} is not a list of at least one value`, `Pass ${field} as a list of 1 to ${max} values.`)
  if (value.length > max) throw invalid(`the ${field} holds ${value.length} values, over ${max}`, `Pass at most ${max} values.`)
  return value.map((entry) => requiredText(entry, `${field} value`, each))
}

/** An optional list of URLs, at most `max` of them. */
export function optionalUrls(input: Readonly<Record<string, unknown>>, field: string, max: number): string[] | undefined {
  if (!Object.hasOwn(input, field)) return undefined
  const value = input[field]
  if (!Array.isArray(value) || value.length === 0) throw invalid(`the ${field} is not a list of at least one URL`, `Pass ${field} as a list of 1 to ${max} URLs.`)
  if (value.length > max) throw invalid(`the ${field} holds ${value.length} URLs, over ${max}`, `Pass at most ${max} URLs.`)
  return value.map((entry) => urlOf(entry, `${field} value`))
}

/** The bytes a request's JSON takes, which a plan must hold. */
export function bytesOf(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8")
}

/** The most bytes of JSON one preview's request may take, inside the contract's 64 KB plan. */
const REQUEST_BUDGET = 48_000

/** Refuse a request whose plan would not fit, naming the size and the next step. */
export function checkBudget(request: Readonly<Record<string, unknown>>): void {
  const bytes = bytesOf(request)
  if (bytes <= REQUEST_BUDGET) return
  throw invalid(
    `the request is ${bytes} bytes, over the ${REQUEST_BUDGET} bytes one plan holds`,
    "Send less in one call, or split it into several smaller calls.",
  )
}
