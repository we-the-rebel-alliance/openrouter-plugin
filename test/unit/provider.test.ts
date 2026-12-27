import assert from "node:assert/strict"
import { test } from "node:test"
import { createMcpProvider, MCP_URL, serverConfig, serverLabel, serverName, signalOf, type McpServerEntry } from "../../src/provider/mcp.ts"
import { createProvider } from "../../src/provider/tools.ts"
import { createMcpActionAllowance } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../../src/manifest.ts"
import { MCP_ROUTES } from "../../src/mcp-routes.ts"
import { entry } from "../support/handlers.ts"

function providerFor(entries: readonly McpServerEntry[]) {
  return createMcpProvider({ list: async () => ({ data: entries }) })
}

test("connected is ready, and holds no reason", () => {
  assert.deepEqual(signalOf(entry("work")), { state: "ready" })
})

test("needs_auth is needs_sign_in, with a redacted reason", () => {
  const signal = signalOf(entry("work", "needs_auth", "sign in at https://mcp.openrouter.ai/auth?code=abc123"))
  assert.equal(signal.state, "needs_sign_in")
  assert.equal(signal.reason, "sign in at https://mcp.openrouter.ai/auth?code=…")
})

test("failed is error, with the server's reason redacted and cut to one line", () => {
  const signal = signalOf(entry("work", "failed", "the provider said Bearer abcdefghijklmnop"))
  assert.equal(signal.state, "error")
  assert.equal(signal.reason, "the provider said Bearer …")
  assert.ok((signal.reason ?? "").length <= 160)
})

test("a failure OpenCode gives no text for still says what happened", () => {
  assert.deepEqual(signalOf(entry("work", "failed")), { state: "error", reason: "OpenCode could not connect to the server" })
  assert.deepEqual(signalOf(entry("work", "needs_auth")), { state: "needs_sign_in", reason: "the server needs a sign-in" })
})

test("disabled and pending are errors with the contract's wording", () => {
  assert.deepEqual(signalOf(entry("work", "disabled")), { state: "error", reason: "the server is disabled" })
  assert.deepEqual(signalOf(entry("work", "pending")), { state: "error", reason: "the server is still connecting" })
})

test("an alias OpenCode does not list is an error, never a silent default", () => {
  assert.deepEqual(signalOf(undefined), { state: "error", reason: "OpenCode lists no such server" })
})

test("each alias reads its own server, so one account's failure never colours another", async () => {
  const entries = [entry("work", "failed", "timeout"), entry("personal")]
  const signals = await providerFor(entries).signals(["work", "personal"])
  assert.deepEqual(Object.keys(signals), ["work", "personal"])
  assert.equal(signals.work?.state, "error")
  assert.equal(signals.work?.reason, "timeout")
  assert.equal(signals.personal?.state, "ready")
})

test("an alias whose server is absent is an error beside the aliases that are ready", async () => {
  const signals = await providerFor([entry("work")]).signals(["work", "personal"])
  assert.equal(signals.work?.state, "ready")
  assert.deepEqual(signals.personal, { state: "error", reason: "OpenCode lists no such server" })
})

test("the provider finds one server by name and answers nothing for an unlisted name", async () => {
  const provider = providerFor([entry("work"), entry("personal")])
  assert.equal((await provider.server("openrouter-work"))?.name, "openrouter-work")
  assert.equal(await provider.server("openrouter-elsewhere"), undefined)
  assert.equal((await provider.servers()).length, 2)
})

test("the server name and the probe label follow the contract's one naming rule", () => {
  assert.equal(serverName("default"), "openrouter")
  assert.equal(serverName("work"), "openrouter-work")
  assert.equal(serverLabel("default"), "OpenRouter")
  assert.equal(serverLabel("work"), "OpenRouter (work)")
})

test("every alias signs in to the one hosted MCP URL with its own OAuth, and the config carries no display field", () => {
  assert.deepEqual(serverConfig(), { type: "remote", url: MCP_URL, oauth: {} })
  assert.equal(MCP_URL, "https://mcp.openrouter.ai/mcp")
})

// ── The tool executor's own errors ────────────────────────────────────

/** A provider whose paid executor throws `error`, over one connected alias. */
function throwingProvider(error: unknown) {
  return createProvider(
    {
      list: async () => [
        {
          id: "openrouter-work_send-message",
          async execute(): Promise<never> {
            throw error
          },
        },
      ],
    },
    { list: async () => ({ data: [entry("work")] }) },
  )
}

/** One call the runner needs: a cancelled-free signal and a no-op progress. */
const runnerCall = {
  account: "work",
  sessionID: "ses_test",
  agent: "build",
  messageID: "msg_test",
  id: "call_test",
  signal: new AbortController().signal,
  progress: async () => undefined,
  door: "tool" as const,
}

test("a permission the host blocked keeps PERMISSION_DENIED and is proven non-dispatch, bare or wrapped in Tool.Error", async () => {
  for (const tag of ["Permission.BlockedError", "Permission.DeclinedError", "Permission.CorrectedError"]) {
    const bare = Object.assign(new Error("the person declined this call"), { _tag: tag })
    const wrapped = Object.assign(new Error("Tool.Error"), { _tag: "Tool.Error", name: "Tool.Error", error: bare })
    for (const error of [bare, wrapped]) {
      await assert.rejects(
        () => throwingProvider(error).runPaid(runnerCall, "send-message", {}),
        (thrown: unknown) => {
          const refusal = thrown as { code?: unknown; dispatch?: unknown }
          assert.equal(refusal.code, "PERMISSION_DENIED", tag)
          assert.equal(refusal.dispatch, "none", tag)
          return true
        },
      )
    }
  }
})

test("an OpenCode Tool.Error is unwrapped, so its own message reaches the ambiguous refusal", async () => {
  const error = Object.assign(new Error("Tool.Error"), { _tag: "Tool.Error", error: new Error("the vendor timed out") })
  await assert.rejects(
    () => throwingProvider(error).runPaid(runnerCall, "send-message", {}),
    (thrown: unknown) => {
      const refusal = thrown as { code?: unknown; message?: unknown; dispatch?: unknown }
      assert.equal(refusal.code, "UNAVAILABLE")
      assert.equal(refusal.dispatch, "uncertain")
      assert.match(String(refusal.message), /the vendor timed out/)
      return true
    },
  )
})

test("the stock host runs a paid commit through its fresh inner call id, while the shared guard asks on a direct raw call", async () => {
  let entered = 0
  let innerID = ""
  let allowedDuring = false
  const allowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases: ["work"], manifest, routes: MCP_ROUTES })
  const action = "openrouter-work_generate-image"
  const provider = createProvider(
    {
      list: async () => [
        {
          id: "openrouter-work_generate-image",
          async execute(_input: unknown, context: unknown) {
            entered += 1
            innerID = typeof context === "object" && context !== null && "id" in context ? String((context as { id?: unknown }).id) : ""
            allowedDuring = allowance.allows(innerID, action)
            return { output: { data: { id: "gen-1", total_cost: "0.000003" } } }
          },
        },
      ],
    },
    { list: async () => ({ data: [entry("work")] }) },
    allowance,
  )
  assert.match(allowance.routeFor("generate-image")?.plan ?? "", /plan_image/)
  assert.equal(allowance.allows("call_direct", action), false)
  const result = await provider.runPaid(runnerCall, "generate-image", { prompt: "A lighthouse." })
  assert.equal(result.output !== undefined, true)
  assert.equal(entered, 1)
  assert.match(innerID, /^call_[0-9a-f-]{36}$/)
  assert.equal(allowedDuring, true)
  assert.equal(allowance.allows(innerID, action), false, "the allowance is released after the call")
})

test("a missing read executor is a proven non-dispatch UNAVAILABLE, not a paid outcome", async () => {
  const provider = createProvider({ list: async () => [] }, { list: async () => ({ data: [entry("work")] }) })
  await assert.rejects(
    () => provider.run(runnerCall, "list-model-endpoints", { model: "synthetic/atlas-1" }),
    (thrown: unknown) => {
      const refusal = thrown as { code?: unknown; message?: unknown; dispatch?: unknown }
      assert.equal(refusal.code, "UNAVAILABLE")
      assert.equal(refusal.dispatch, "none")
      assert.match(String(refusal.message), /nothing was dispatched/)
      return true
    },
  )
})
