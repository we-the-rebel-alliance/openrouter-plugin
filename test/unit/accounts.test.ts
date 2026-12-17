import assert from "node:assert/strict"
import { test } from "node:test"
import { accountsOf, resolveAccount } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { manifest } from "../../src/manifest.ts"
import {
  API_KEY_METHOD_ID,
  readOpenRouterOptions,
  registerOpenRouterAccounts,
  type AccountsContext,
  type OpenRouterAccountsRegistration,
} from "../../src/accounts.ts"
import { MCP_URL } from "../../src/provider/mcp.ts"

/** A context with the two transforms, capturing the MCP servers a plugin registers. */
function context() {
  const servers = new Map<string, Record<string, unknown>>()
  const fake = {
    integration: {
      transform: async () => {
        throw new Error("the mcp mechanism must not touch the integration transform")
      },
    },
    mcp: {
      transform: async (callback: (editor: { set(name: string, config: Record<string, unknown>): void }) => void) => {
        callback({ set: (name, config) => void servers.set(name, config) })
        return { dispose: async () => undefined }
      },
    },
  } as unknown as AccountsContext
  return { fake, servers }
}

test("the mcp mechanism registers one server per alias, named for the account", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, { accounts: { work: {}, personal: {} } })
  assert.equal(registration.mechanism, "mcp")
  assert.deepEqual(
    registration.accounts.map((account) => account.name),
    ["openrouter-work", "openrouter-personal"],
  )
  assert.deepEqual(servers.get("openrouter-work"), {
    type: "remote",
    url: MCP_URL,
    oauth: {},
  })
  assert.deepEqual(servers.get("openrouter-personal"), {
    type: "remote",
    url: MCP_URL,
    oauth: {},
  })
  assert.deepEqual(registration.problems, [])
  await registration.dispose?.()
})

test("with no accounts option the plugin has one default server, named for the plugin", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, {})
  assert.deepEqual(
    registration.accounts.map((account) => account.name),
    ["openrouter"],
  )
  assert.deepEqual(servers.get("openrouter"), { type: "remote", url: "https://mcp.openrouter.ai/mcp", oauth: {} })
  await registration.dispose?.()
})

test("the server URL is the vendor's one hosted MCP endpoint", () => {
  assert.equal(MCP_URL, "https://mcp.openrouter.ai/mcp")
})

test("a bad alias is reported and registers no server", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, { accounts: { Work: {} } })
  assert.ok(registration.problems.length > 0)
  assert.equal(servers.size, 0)
})

test("a profile that carries an undeclared setting is refused", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, { accounts: { work: { region: "eu" } } })
  assert.ok(registration.problems.length > 0)
  assert.equal(servers.size, 0)
})

const fakeKey = (tag: string): string => ["or", "key", tag].join("-")

test("credential and apiKeyEnv configure long-lived Bearer auth with oauth disabled", async () => {
  const workKey = fakeKey("work-1")
  const personalKey = fakeKey("personal-1")
  const pastedKey = fakeKey("pasted-1")
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(
    fake,
    manifest,
    {
      accounts: {
        work: { credential: { kind: "env", name: "OPENROUTER_WORK_KEY" } },
        personal: { apiKeyEnv: "OPENROUTER_PERSONAL_KEY" },
        pasted: { credential: { kind: "pasted", value: pastedKey } },
      },
    },
    {
      OPENROUTER_WORK_KEY: workKey,
      OPENROUTER_PERSONAL_KEY: personalKey,
    },
  )
  assert.deepEqual(registration.problems, [])
  assert.deepEqual(servers.get("openrouter-work"), {
    type: "remote",
    url: MCP_URL,
    oauth: false,
    headers: { Authorization: `Bearer ${workKey}` },
  })
  assert.deepEqual(servers.get("openrouter-personal"), {
    type: "remote",
    url: MCP_URL,
    oauth: false,
    headers: { Authorization: `Bearer ${personalKey}` },
  })
  assert.deepEqual(servers.get("openrouter-pasted"), {
    type: "remote",
    url: MCP_URL,
    oauth: false,
    headers: { Authorization: `Bearer ${pastedKey}` },
  })
  await registration.dispose?.()
})

test("a missing API key env variable records a problem for that alias without blocking valid aliases", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(
    fake,
    manifest,
    {
      accounts: {
        work: { credential: { kind: "env", name: "MISSING_OR_KEY" } },
        personal: {},
      },
    },
    {},
  )
  assert.equal(registration.problems.length, 1)
  assert.match(registration.problems[0] ?? "", /MISSING_OR_KEY/)
  assert.equal(servers.has("openrouter-work"), false)
  assert.deepEqual(servers.get("openrouter-personal"), { type: "remote", url: MCP_URL, oauth: {} })
  await registration.dispose?.()
})

test("top-level and per-alias oauth overrides apply hosted redirect_uri, callback_port and metadata URL", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, {
    oauth: {
      redirect_uri: "https://vm.example.test/oauth/callback",
      callback_port: 8765,
      auth_server_metadata_url: "https://auth.example.test/.well-known/oauth-authorization-server",
    },
    accounts: {
      work: {},
      local: { oauth: { redirect_uri: "http://127.0.0.1:9000/callback" } },
    },
  })
  assert.deepEqual(registration.problems, [])
  assert.deepEqual(servers.get("openrouter-work"), {
    type: "remote",
    url: MCP_URL,
    oauth: {
      redirect_uri: "https://vm.example.test/oauth/callback",
      callback_port: 8765,
      auth_server_metadata_url: "https://auth.example.test/.well-known/oauth-authorization-server",
    },
  })
  assert.deepEqual(servers.get("openrouter-local"), {
    type: "remote",
    url: MCP_URL,
    oauth: {
      redirect_uri: "http://127.0.0.1:9000/callback",
      auth_server_metadata_url: "https://auth.example.test/.well-known/oauth-authorization-server",
    },
  })
  await registration.dispose?.()
})

test("invalid oauth options and mixing oauth with apiKeyEnv are refused with OPTIONS_INVALID", async () => {
  assert.throws(() => readOpenRouterOptions({ oauth: { redirect_uri: "https://vm.example.test/cb" } }), /OPTIONS_INVALID:.*callback_port/)
  assert.throws(() => readOpenRouterOptions({ oauth: { redirect_uri: "http://127.0.0.1:8765/cb", callback_port: 8765 } }), /OPTIONS_INVALID:.*callback_port/)
  assert.throws(() => readOpenRouterOptions({ oauth: { auth_server_metadata_url: "http://insecure.test/meta" } }), /OPTIONS_INVALID:.*https:/)
  const { fake } = context()
  await assert.rejects(
    () =>
      registerOpenRouterAccounts(fake, manifest, {
        accounts: { work: { apiKeyEnv: "OPENROUTER_KEY", oauth: { redirect_uri: "http://127.0.0.1:8765/cb" } } },
      }),
    /OPTIONS_INVALID:.*cannot set both oauth/,
  )
})

test("OAuth aliases attach the /connect long-lived API key sign-in method with expires: 0", async () => {
  const registeredMethods: Record<string, unknown>[] = []
  const fake = {
    integration: {
      transform: async (callback: (editor: unknown) => void) => {
        callback({
          get: (id: string) => (id === "mcp_openrouter" ? { id, name: "openrouter" } : undefined),
          method: {
            list: () => [],
            update: (entry: Record<string, unknown>) => registeredMethods.push(entry),
          },
        })
        return { dispose: async () => undefined }
      },
    },
    mcp: {
      list: async () => ({ data: [{ name: "openrouter", integrationID: "mcp_openrouter", status: { status: "needs_auth" } }] }),
      transform: async (callback: (editor: { set(name: string, config: Record<string, unknown>): void }) => void) => {
        callback({ set: () => undefined })
        return { dispose: async () => undefined }
      },
    },
  } as unknown as AccountsContext

  const registration = await registerOpenRouterAccounts(fake, manifest, {})
  try {
    // Allow initial startup poll tick to settle
    await new Promise((resolve) => setTimeout(resolve, 20))
    const attached = registeredMethods.find((entry) => (entry.method as { id?: string } | undefined)?.id === API_KEY_METHOD_ID)
    assert.ok(attached !== undefined, "expected openrouter-api-key method to be attached")
    const authorize = attached.authorize as () => Promise<{ mode: string; callback(code: string): Promise<Record<string, unknown>> }>
    const flow = await authorize()
    assert.equal(flow.mode, "code")
    await assert.rejects(() => flow.callback("  "), /INPUT_INVALID/)
    await assert.rejects(() => flow.callback("bad key"), /INPUT_INVALID/)
    const longLived = fakeKey("long-lived")
    const credential = await flow.callback(`  ${longLived}  `)
    assert.deepEqual(credential, {
      type: "oauth",
      methodID: API_KEY_METHOD_ID,
      access: longLived,
      refresh: "",
      expires: 0,
      metadata: { tokenType: "Bearer", authMode: "api-key" },
    })
    assert.equal(typeof attached.revoke, "function")
  } finally {
    await registration.dispose?.()
  }
})

test("registers, resolves and revokes default, work and personal independently", async () => {
  const { fake, servers } = context()
  const revoked: string[] = []
  const options = { accounts: { default: {}, work: {}, personal: {} } }
  const registration: OpenRouterAccountsRegistration = await registerOpenRouterAccounts(fake, manifest, options, {}, {
    onRevoke: (alias) => {
      revoked.push(alias)
    },
  })
  assert.deepEqual([...servers.keys()], ["openrouter", "openrouter-work", "openrouter-personal"])
  const plan = accountsOf(manifest, options)
  assert.equal(plan.ok, true)
  if (plan.ok) {
    assert.deepEqual(resolveAccount(plan.value.accounts, { account: "default" }), { ok: true, alias: "default" })
    assert.deepEqual(resolveAccount(plan.value.accounts, { account: "work" }), { ok: true, alias: "work" })
    assert.deepEqual(resolveAccount(plan.value.accounts, { account: "personal" }), { ok: true, alias: "personal" })
  }
  await registration.revoke("work")
  await registration.revoke("unknown")
  assert.deepEqual(revoked, ["work"])
  await registration.dispose()
})

test("disconnecting one alias via event stream or OAuth revoke clears only that alias", async () => {
  const servers = new Map<string, unknown>()
  const registeredMethods: Array<{ integrationID: string; method: { id: string }; revoke?: () => Promise<void> }> = []
  const states: Record<"default" | "work" | "personal", "connected" | "needs_auth"> = {
    default: "connected",
    work: "connected",
    personal: "connected",
  }
  const activeCreds: Record<string, { type: "credential"; id: string; label: string } | undefined> = {
    mcp_default: { type: "credential", id: "cred_default", label: "Default User" },
    mcp_work: { type: "credential", id: "cred_work", label: "Work User" },
    mcp_personal: { type: "credential", id: "cred_personal", label: "Personal User" },
  }
  let emitEvent: ((event: unknown) => void) | undefined
  let closeEvents: (() => void) | undefined
  const fake = {
    integration: {
      transform: async (callback: (editor: unknown) => void) => {
        callback({
          get: (id: string) => ({ id, name: id }),
          method: {
            list: () => [],
            update: (entry: { integrationID: string; method: { id: string }; revoke?: () => Promise<void> }) => {
              registeredMethods.push(entry)
            },
          },
        })
        return { dispose: async () => undefined }
      },
      connection: {
        active: async (integrationID: string) => activeCreds[integrationID],
      },
    },
    mcp: {
      transform: async (callback: (editor: { set(name: string, config: unknown): void }) => void) => {
        callback({ set: (name, config) => void servers.set(name, config) })
        return { dispose: async () => undefined }
      },
      list: async () => ({
        data: [
          { name: "openrouter", status: { status: states.default }, integrationID: "mcp_default" },
          { name: "openrouter-work", status: { status: states.work }, integrationID: "mcp_work" },
          { name: "openrouter-personal", status: { status: states.personal }, integrationID: "mcp_personal" },
        ],
      }),
    },
    event: {
      subscribe: ({ types, signal }: { types?: readonly string[]; signal?: AbortSignal }) => ({
        async *[Symbol.asyncIterator]() {
          if (types?.includes("integration.updated") && !types.includes("mcp.status.changed")) return
          while (signal?.aborted !== true) {
            const next = await new Promise<unknown | undefined>((resolve) => {
              emitEvent = resolve
              closeEvents = () => resolve(undefined)
              signal?.addEventListener("abort", () => resolve(undefined), { once: true })
            })
            if (next === undefined) break
            yield next
          }
        },
      }),
    },
  } as unknown as AccountsContext

  const revoked: string[] = []
  const reg = await registerOpenRouterAccounts(
    fake,
    manifest,
    { accounts: { default: {}, work: {}, personal: {} } },
    {},
    {
      onRevoke: (alias) => {
        revoked.push(alias)
      },
    },
  )
  await new Promise((resolve) => setTimeout(resolve, 20))
  states.work = "needs_auth"
  activeCreds.mcp_work = undefined
  emitEvent?.({ type: "mcp.status.changed", data: { server: "openrouter-work" } })
  await new Promise((resolve) => setTimeout(resolve, 20))

  const personalMethod = registeredMethods.find((item) => item.integrationID === "mcp_personal" && item.method.id === API_KEY_METHOD_ID)
  assert.ok(personalMethod?.revoke !== undefined, "expected revoke callback on per-alias integration method")
  await personalMethod.revoke()

  closeEvents?.()
  await reg.dispose()

  assert.deepEqual(revoked, ["work", "personal"])
})
