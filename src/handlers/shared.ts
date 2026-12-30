/** The shapes the handlers share. */
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { refusal, RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"

/** A method that takes no input. */
export const EMPTY: JsonSchema = { type: "object", properties: {}, additionalProperties: false }

/** Refuse a source name a method does not read; an absent source is the method's own default. */
export function sourceOf(input: Readonly<Record<string, unknown>>, expected: string): void {
  const named = input.source
  if (named === undefined) return
  if (typeof named !== "string" || named !== expected) {
    throw new RegisterError(
      refusal("SOURCE_UNKNOWN", `this method reads one source, ${expected}`, `Leave source out, or pass "${expected}".`),
    )
  }
}
