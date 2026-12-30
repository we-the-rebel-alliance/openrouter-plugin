/** `probe`: which OpenCode MCP server an account signs in to. It reads no OpenRouter content. */
import { parseProbeInput, PROBE_SCHEMA } from "@we-the-rebel-alliance/plugin-contract/events"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { refusal, RegisterError, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { serverLabel, serverName } from "../provider/mcp.ts"
import type { HandlerRuntime } from "./index.ts"

/** The handler's own input: the source to name and nothing else. The register adds `account`. */
const PROBE_INPUT: JsonSchema = {
  type: "object",
  properties: {
    source: { type: "string", description: "The source to name; leave it out for credits." },
  },
  additionalProperties: false,
}

/**
 * `probe` answers OpenCode's own connection identity for one alias: the server the plugin registered, never a provider
 * identity, and never a credential. The server entry itself is the proof that the alias was registered.
 */
export function probeHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description: "Report which OpenCode MCP server an account signs in to for one source. It reads no OpenRouter content.",
    input: PROBE_INPUT,
    output: PROBE_SCHEMA,
    async run(input, call) {
      const parsed = parseProbeInput(input)
      if (!parsed.ok) {
        throw new RegisterError(
          refusal("INPUT_INVALID", `the probe input is invalid: ${parsed.problems.join("; ")}`, "Pass only source, as the method's schema describes."),
        )
      }
      const names = runtime.manifest.sources.flatMap((source) => {
        const named = source.input?.source
        return typeof named === "string" ? [named] : []
      })
      const source = parsed.value.source ?? names[0] ?? "openrouter"
      if (!names.includes(source)) {
        throw new RegisterError(refusal("SOURCE_UNKNOWN", `${source} is not a source of this plugin`, `Leave source out, or pass one of ${names.join(", ")}.`))
      }
      const name = serverName(call.account)
      const entry = await runtime.provider.server(name)
      if (entry === undefined) {
        throw new RegisterError(
          refusal("UNAVAILABLE", `OpenCode lists no MCP server ${name} for the ${call.account} account`, "Reload OpenCode so the plugin registers its servers, then probe again."),
        )
      }
      return {
        source,
        account: call.account,
        owner: { id: `mcp:${name}`, label: serverLabel(call.account), verified: false },
        trust: "untrusted",
      }
    },
  }
}
