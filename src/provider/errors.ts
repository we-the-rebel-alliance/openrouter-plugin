/**
 * The failure one OpenRouter tool call answers with, in the contract's one form (contract §12).
 *
 * A handler may throw any error carrying `code`, `what` and `next`, and the register maps it to the table and redacts
 * both sentences. This class keeps that shape, so a provider refusal and a handler refusal read the same. The cause is
 * one line, redacted and cut: a key or a signed link never reaches status, a log line or a model.
 */
import { redactReason } from "@we-the-rebel-alliance/plugin-contract/accounts"

/** The contract codes a tool call answers with. */
type ToolErrorCode = "UNAVAILABLE" | "NEEDS_SIGN_IN" | "PERMISSION_DENIED"

/** A call that did not run: the contract's code, what happened, and what to do next. */
export class ToolError extends Error {
  readonly code: ToolErrorCode
  readonly what: string
  readonly next: string

  constructor(code: ToolErrorCode, what: string, next: string) {
    const clean = redactReason(what)
    super(`${code}: ${clean}. Next step: ${next}`)
    this.name = "ToolError"
    this.code = code
    this.what = clean
    this.next = next
  }
}

/** The sign-in sentence for one alias's server. */
export const signInNext = (server: string) =>
  `Sign in to OpenRouter for this account: run /connect and choose ${server}, or opencode mcp auth ${server}.`
