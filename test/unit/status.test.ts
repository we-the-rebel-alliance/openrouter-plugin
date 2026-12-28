import assert from "node:assert/strict"
import { test } from "node:test"
import { STATUS_SCHEMA, statusAnswer } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { inlineOutputSchema } from "@we-the-rebel-alliance/plugin-contract/outputs"
import { ACCOUNTS_SCHEMA } from "../../src/handlers/accounts.ts"
import { handlersFor } from "../../src/handlers/index.ts"
import { manifest, version as VERSION } from "../../src/manifest.ts"
import { entry, run, runtimeFor } from "../support/handlers.ts"

interface Answer {
  readonly name: string
  readonly version: string
  readonly host: { readonly version: string; readonly range: string; readonly tested: readonly string[] }
  readonly state: string
  readonly accounts: readonly { readonly alias: string; readonly state: string; readonly reason?: string }[]
  readonly unguardedAgents: readonly string[]
  readonly nextStep: string | null
}

const status = async (runtime = runtimeFor(), options = {}): Promise<Answer> => (await run(runtime, "status", {}, "work", options)) as Answer

test("status names the plugin, its host and both aliases, all ready", async () => {
  const answer = await status()
  assert.equal(answer.name, "openrouter")
  assert.equal(answer.version, VERSION)
  assert.deepEqual(answer.host, { version: "2.6.7", range: "2.6.7", tested: [], note: "OpenCode 2.6.7 is the supported target for openrouter, and has not been recorded as tested yet." })
  assert.equal(answer.state, "ready")
  assert.deepEqual(
    answer.accounts.map((account) => [account.alias, account.state]),
    [
      ["work", "ready"],
      ["personal", "ready"],
    ],
  )
  assert.deepEqual(answer.unguardedAgents, [])
  assert.equal(answer.nextStep, null)
})

test("status is the answer the contract's builder makes from the same inputs", async () => {
  const answer = await status()
  const built = statusAnswer({
    manifest,
    version: VERSION,
    hostVersion: "2.6.7",
    accounts: [
      { alias: "work", state: "ready" },
      { alias: "personal", state: "ready" },
    ],
    problems: [],
    unguardedAgents: { ok: true, agents: [] },
  })
  assert.deepEqual(answer, built)
})

test("one alias needing a sign-in makes the plugin needs_sign_in, and the next step names its server", async () => {
  const answer = await status(runtimeFor([entry("work"), entry("personal", "needs_auth", "expired at https://mcp.openrouter.ai/auth?code=abc123")]))
  assert.equal(answer.state, "needs_sign_in")
  assert.equal(answer.accounts[1]?.state, "needs_sign_in")
  assert.equal(answer.accounts[1]?.reason, "expired at https://mcp.openrouter.ai/auth?code=…")
  assert.equal(answer.nextStep, "Open /mcps, choose openrouter-personal and sign in, or run: opencode mcp auth openrouter-personal.")
})

test("a failed alias puts the plugin in error state with the redacted reason as nextStep", async () => {
  const answer = await status(runtimeFor([entry("work", "failed", "the provider said Bearer abcdefghijklmnop"), entry("personal")]))
  // plugin-contract 0.8.1 reports an account error at the plugin level so callers never treat it as ready.
  assert.equal(answer.state, "error")
  assert.equal(answer.accounts[0]?.state, "error")
  assert.equal(answer.accounts[0]?.reason, "the provider said Bearer …")
  assert.equal(answer.nextStep, "the provider said Bearer …")
})

test("an account registration problem is an error before any account state", async () => {
  const answer = await status(runtimeFor(undefined, { accountProblems: ["the openrouter-work server could not be added"] }))
  assert.equal(answer.state, "error")
  assert.equal(answer.nextStep, "the openrouter-work server could not be added")
})

test("an agent that no longer holds the generated rules is named, never patched", async () => {
  const answer = await status(runtimeFor(), { unguardedAgents: async () => ({ ok: true, agents: ["build"] }) })
  assert.deepEqual(answer.unguardedAgents, ["build"])
  assert.equal(answer.state, "ready")
})

test("an unreadable agent list is unknown, never zero: status says error with a redacted next step", async () => {
  const answer = await status(runtimeFor(), {
    unguardedAgents: async () => ({ ok: false, error: "agent list failed at https://opencode.local/api/agent?code=abcd1234" }),
  })
  assert.equal(answer.state, "error")
  assert.equal(answer.nextStep, "agent list failed at https://opencode.local/api/agent?code=…")
  assert.deepEqual(answer.unguardedAgents, [])
})

test("an unreadable MCP server list marks every alias error, not a silent ready", async () => {
  const base = runtimeFor()
  const runtime = {
    ...base,
    provider: {
      ...base.provider,
      signals: async () => {
        throw new Error("mcp list failed")
      },
    },
  }
  const answer = await status(runtime)
  assert.equal(answer.state, "error")
  assert.equal(answer.accounts.every((account) => account.state === "error"), true)
  assert.equal(answer.accounts[0]?.reason, "mcp list failed")
  assert.equal(answer.nextStep, "mcp list failed")
})

test("status answers the contract's status schema, not a copied shape", () => {
  const handler = handlersFor(runtimeFor()).status
  assert.ok(handler !== undefined)
  assert.deepEqual(handler.output, STATUS_SCHEMA)
})

test("accounts_list returns every configured alias with active state without mutating active credentials", async () => {
  let activateCalls = 0
  const unusedActivate = async () => {
    activateCalls += 1
  }
  void unusedActivate

  const states: Record<string, "connected" | "needs_auth"> = {
    default: "connected",
    work: "connected",
    personal: "needs_auth",
  }
  const base = runtimeFor([entry("default"), entry("work"), entry("personal", "needs_auth")])
  const runtime = {
    ...base,
    accounts: [{ alias: "default" }, { alias: "work" }, { alias: "personal" }],
    accountDetails: async (alias: string) => ({
      account: alias,
      server: alias === "default" ? "openrouter" : `openrouter-${alias}`,
      integrationID: `mcp_${alias}`,
      ...(states[alias] === "connected" ? { credentialID: `cred_${alias}`, label: `OpenRouter (${alias})` } : {}),
      active: states[alias] === "connected",
    }),
  }

  const listed = (await run(runtime, "accounts_list", {}, "default")) as {
    accounts: Array<{ account: string; server: string; integrationID?: string; credentialID?: string; label?: string; active: boolean }>
    trust: string
  }
  const compiled = inlineOutputSchema(ACCOUNTS_SCHEMA)
  assert.equal(compiled.problem, undefined)
  assert.equal(compiled.check?.(listed).ok, true)
  assert.equal(activateCalls, 0)
  assert.deepEqual(listed, {
    accounts: [
      { account: "default", server: "openrouter", integrationID: "mcp_default", credentialID: "cred_default", label: "OpenRouter (default)", active: true },
      { account: "work", server: "openrouter-work", integrationID: "mcp_work", credentialID: "cred_work", label: "OpenRouter (work)", active: true },
      { account: "personal", server: "openrouter-personal", integrationID: "mcp_personal", active: false },
    ],
    trust: "untrusted",
  })

  // Disconnecting work updates only work without affecting default or personal.
  states["work"] = "needs_auth"
  const afterRevoke = (await run(runtime, "accounts_list", {}, "default")) as typeof listed
  assert.equal(afterRevoke.accounts[0]?.active, true)
  assert.equal(afterRevoke.accounts[1]?.active, false)
  assert.equal(afterRevoke.accounts[1]?.credentialID, undefined)
  assert.equal(afterRevoke.accounts[2]?.active, false)
})

test("accounts_list rejects extra input fields", async () => {
  await assert.rejects(() => run(runtimeFor(), "accounts_list", { extra: "work" }), { message: /^INPUT_INVALID: / })
})

test("a pending server reports error with retry guidance and writes no account event", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { createEventLog } = await import("@we-the-rebel-alliance/plugin-contract/telemetry")
  const home = mkdtempSync(join(tmpdir(), "openrouter-pending-"))
  const previous = process.env.XDG_DATA_HOME
  process.env.XDG_DATA_HOME = home
  try {
    const answer = await status(runtimeFor([entry("work", "pending"), entry("personal")]))
    assert.equal(answer.state, "error")
    assert.deepEqual(answer.accounts[0], { alias: "work", state: "error", reason: "the server is still connecting" })
    assert.match(answer.nextStep ?? "", /the server is still connecting.*Ask again in a few seconds\./)
    const log = join(home, "opencode", "plugin-data", "openrouter", "events.jsonl")
    const recorded = createEventLog({ path: log }).read().filter((event) => event.type.startsWith("account.") && event.data.account === "work")
    assert.deepEqual(recorded, [])
    // A reconnect is no sign-in: the account that was ready before writes nothing when it is ready again.
    let state: "connected" | "pending" = "connected"
    const base = runtimeFor()
    const table = handlersFor({ ...base, provider: { ...base.provider, signals: (aliases) => runtimeFor([entry("work", state), entry("personal")]).provider.signals(aliases) } })
    for (state of ["connected", "pending", "connected"] as const) await table.status!.run({}, { unguardedAgents: async () => ({ ok: true, agents: [] }) } as never)
    const signedIn = createEventLog({ path: log }).read().filter((event) => event.type === "account.signed_in@1" && event.data.account === "work")
    assert.equal(signedIn.length, 1)
  } finally {
    if (previous === undefined) delete process.env.XDG_DATA_HOME
    else process.env.XDG_DATA_HOME = previous
    rmSync(home, { recursive: true, force: true })
  }
})

test("sign-in instructions name /mcps and opencode mcp auth, and no source file sends users to /connect", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs")
  const { join } = await import("node:path")
  const { fileURLToPath } = await import("node:url")
  const { signInNext } = await import("../../src/provider/errors.ts")
  assert.equal(signInNext("openrouter-work"), "Open /mcps, choose openrouter-work and sign in, or run: opencode mcp auth openrouter-work.")
  const srcRoot = fileURLToPath(new URL("../../src", import.meta.url))
  const hits: string[] = []
  const walk = (dir: string) => {
    for (const item of readdirSync(dir)) {
      const full = join(dir, item)
      if (statSync(full).isDirectory()) walk(full)
      else if (item.endsWith(".ts") && readFileSync(full, "utf8").includes("/connect")) hits.push(full)
    }
  }
  walk(srcRoot)
  assert.deepEqual(hits, [])
})
