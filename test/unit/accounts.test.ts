import assert from "node:assert/strict"
import { test } from "node:test"
import { accountsOf, resolveAccount } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { manifest } from "../../src/manifest.ts"
import {
  accountDetailsFor,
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
      connection: {
        active: async (integrationID: string) =>
          integrationID === "mcp_personal"
            ? undefined
            : { type: "credential", id: `cred_${integrationID}`, label: `Label for ${integrationID}` },
      },
    },
    mcp: {
      list: async () => ({
        data: [
          { name: "openrouter-work", integrationID: "mcp_work", status: { status: "connected" } },
          { name: "openrouter-personal", integrationID: "mcp_personal", status: { status: "needs_auth" } },
        ],
      }),
      transform: async (callback: (editor: { set(name: string, config: Record<string, unknown>): void }) => void) => {
        callback({ set: (name, config) => void servers.set(name, config) })
        return { dispose: async () => undefined }
      },
    },
  } as unknown as AccountsContext
  return { fake, servers }
}

test("the mcp mechanism registers one OAuth-only server per alias, named for the account", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, { accounts: { work: {}, personal: {} } })
  assert.equal(registration.mechanism, "mcp")
  assert.deepEqual(
    registration.accounts.map((account) => account.name),
    ["openrouter-work", "openrouter-personal"],
  )
  assert.deepEqual(servers.get("openrouter-work"), { type: "remote", url: MCP_URL, oauth: {} })
  assert.deepEqual(servers.get("openrouter-personal"), { type: "remote", url: MCP_URL, oauth: {} })
  for (const config of servers.values()) {
    assert.equal("headers" in config, false, "the plugin supplies no Authorization header")
    assert.equal("apiKey" in config, false, "the plugin supplies no API key")
    assert.notEqual(config.oauth, false, "OAuth is owned by OpenCode, not disabled by the plugin")
  }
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
  const { fake } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, { accounts: { work: { region: "eu" } } })
  assert.ok(registration.problems.length > 0)
})

const fakeKey = (tag: string): string => ["or", "key", tag].join("-")

test("credential and apiKeyEnv configure host-managed static Bearer auth with oauth disabled", async () => {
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
  assert.equal(JSON.stringify(registration).includes(workKey), false, "a key never reaches registration metadata or status")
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

test("oauth overrides and an API key credential cannot be set on the same alias", async () => {
  const { fake, servers } = context()
  await assert.rejects(
    () =>
      registerOpenRouterAccounts(fake, manifest, {
        accounts: { work: { apiKeyEnv: "OPENROUTER_WORK_KEY", oauth: { redirect_uri: "http://127.0.0.1:9000/callback" } } },
      }),
    /cannot set both oauth overrides and an API key credential/,
  )
  assert.equal(servers.size, 0)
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

test("top-level and per-alias oauth overrides apply camelCase redirectUri, callbackPort and metadata URL", async () => {
  const { fake, servers } = context()
  const registration = await registerOpenRouterAccounts(fake, manifest, {
    oauth: {
      redirectUri: "https://vm.example.test/oauth/callback",
      callbackPort: 8765,
      authServerMetadataUrl: "https://auth.example.test/.well-known/oauth-authorization-server",
    },
    accounts: {
      work: {},
      local: { oauth: { redirectUri: "http://127.0.0.1:9000/callback" } },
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

test("invalid oauth options are refused with OPTIONS_INVALID", async () => {
  assert.throws(() => readOpenRouterOptions({ oauth: { redirectUri: "https://vm.example.test/cb" } }), /OPTIONS_INVALID:.*callbackPort/)
  assert.throws(() => readOpenRouterOptions({ oauth: { redirect_uri: "https://vm.example.test/cb" } }), /OPTIONS_INVALID:.*callbackPort/)
  assert.throws(() => readOpenRouterOptions({ oauth: { redirectUri: "http://127.0.0.1:8765/cb", callbackPort: 8765 } }), /OPTIONS_INVALID:.*callbackPort/)
  assert.throws(() => readOpenRouterOptions({ oauth: { redirect_uri: "http://127.0.0.1:8765/cb", callback_port: 8765 } }), /OPTIONS_INVALID:.*callbackPort/)
  assert.throws(() => readOpenRouterOptions({ oauth: { redirectUri: "https://user:secret@vm.example.test/cb", callbackPort: 8765 } }), /OPTIONS_INVALID:.*credentials/)
  assert.throws(() => readOpenRouterOptions({ oauth: { auth_server_metadata_url: "http://insecure.test/meta" } }), /OPTIONS_INVALID:.*https:/)
  assert.throws(
    () => readOpenRouterOptions({ oauth: { redirectUri: "https://vm.example.test/cb", redirect_uri: "https://other.example.test/cb", callbackPort: 8765 } }),
    /OPTIONS_INVALID:.*cannot set both redirectUri and redirect_uri/,
  )
  assert.throws(
    () => readOpenRouterOptions({ oauth: { redirectUri: "https://vm.example.test/cb", callbackPort: 8765, callback_port: 8766 } }),
    /OPTIONS_INVALID:.*cannot set both callbackPort and callback_port/,
  )
  assert.throws(
    () =>
      readOpenRouterOptions({
        oauth: {
          authServerMetadataUrl: "https://auth.example.test/meta",
          auth_server_metadata_url: "https://other.example.test/meta",
        },
      }),
    /OPTIONS_INVALID:.*cannot set both authServerMetadataUrl and auth_server_metadata_url/,
  )
})

test("accounts_list reads only OpenCode's non-secret connection id and label", async () => {
  const { fake } = context()
  const work = await accountDetailsFor(fake, "work")
  const personal = await accountDetailsFor(fake, "personal")
  assert.deepEqual(work, {
    account: "work",
    server: "openrouter-work",
    integrationID: "mcp_work",
    credentialID: "cred_mcp_work",
    label: "Label for mcp_work",
    active: true,
  })
  assert.deepEqual(personal, {
    account: "personal",
    server: "openrouter-personal",
    integrationID: "mcp_personal",
    active: false,
  })
})

test("registers, resolves and disposes default, work and personal independently", async () => {
  const { fake, servers } = context()
  const options = { accounts: { default: {}, work: {}, personal: {} } }
  const registration: OpenRouterAccountsRegistration = await registerOpenRouterAccounts(fake, manifest, options)
  assert.deepEqual([...servers.keys()], ["openrouter", "openrouter-work", "openrouter-personal"])
  const plan = accountsOf(manifest, options)
  assert.equal(plan.ok, true)
  if (plan.ok) {
    assert.deepEqual(resolveAccount(plan.value.accounts, { account: "default" }), { ok: true, alias: "default" })
    assert.deepEqual(resolveAccount(plan.value.accounts, { account: "work" }), { ok: true, alias: "work" })
    assert.deepEqual(resolveAccount(plan.value.accounts, { account: "personal" }), { ok: true, alias: "personal" })
  }
  await registration.dispose()
})
