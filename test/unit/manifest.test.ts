import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { accountName, accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { checkManifest, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { methodEntries } from "@we-the-rebel-alliance/plugin-contract/register"
import { handlersFor } from "../../src/handlers/index.ts"
import { manifest, packageName, version } from "../../src/manifest.ts"
import { runtimeFor } from "../support/handlers.ts"

/** The 21 reads whose own call is free, plus the two recipes that ask first. */
const READS = [
  "get-endpoint-uptime-history",
  "get-model",
  "get-session-cost",
  "list-app-rankings",
  "list-benchmarks",
  "list-daily-model-rankings",
  "list-model-endpoints",
  "list-models",
  "list-providers",
  "list-task-classifications",
  "ping",
  "search-docs",
  "get-batch",
  "get-credits",
  "get-current-key",
  "get-generation",
  "get-preset",
  "get-video",
  "list-batches",
  "list-preset-versions",
  "list-presets",
]

/** The two tools that return a recipe. They ask under `ask-changes` even though they write nothing. */
const RECIPES = ["install-ori-harness", "spawn-ori-eval"]

/** The four tools that create media or text and bill the account. */
const WRITES = ["generate-image", "generate-speech", "generate-video", "transcribe-audio"]

/** The four tools that reach someone: three inference sends and feedback. */
const SENDS = ["send-batch", "send-decision", "send-message", "send-feedback"]

/** The seven tools that spend the account's credit. */
const BILLING = ["send-message", "send-batch", "send-decision", "transcribe-audio", "generate-image", "generate-speech", "generate-video"]

const MCP_ROWS = Object.keys(manifest.methods).filter((method) => method.startsWith("mcp:") && method !== "mcp:*")

test("the package and the manifest share one name, one version and a valid hash", () => {
  assert.equal(manifest.plugin.name, "openrouter")
  assert.equal(packageName, "@we-the-rebel-alliance/openrouter-plugin")
  assert.equal(version, JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version)
  assert.equal(checkManifest(manifest).ok, true)
  assert.match(manifestHash(manifest), /^sha256:[0-9a-f]{64}$/)
})

test("the namespace line is one line inside the manifest schema's 300 characters", () => {
  // The standard and T0 allow 400; MANIFEST_SCHEMA caps plugin.summary at 300, so the stricter bound is the real one.
  assert.ok(!manifest.plugin.summary.includes("\n"))
  assert.ok(manifest.plugin.summary.length <= 300, `${manifest.plugin.summary.length} characters`)
  assert.ok(manifest.plugin.summary.length <= 400)
})

test("the identity names OpenRouter, its domain and its three icons", () => {
  assert.equal(manifest.plugin.title, "OpenRouter")
  assert.deepEqual(manifest.plugin.vendor, { id: "openrouter", name: "OpenRouter", domain: "openrouter.ai" })
  assert.deepEqual(
    manifest.plugin.icons.map((icon) => icon.src),
    ["assets/icon.svg", "assets/icon-128.png", "assets/icon-256.png"],
  )
  assert.deepEqual(manifest.plugin.host, { opencode: "2.6.7", tested: [] })
})

test("accounts support empty profiles, host-managed oauth overrides and host-configured API-key auth", () => {
  assert.deepEqual(manifest.accounts, {
    via: "mcp",
    profile: { $ref: "#/options/properties/accounts/additionalProperties" },
    owner: "mcp",
  })
  const properties = (manifest.options as { readonly properties: Record<string, unknown> }).properties
  assert.deepEqual(Object.keys(properties).sort(), ["access", "accounts", "allowUntestedHost", "oauth"])
  const accounts = properties.accounts as { readonly additionalProperties: { readonly properties: Record<string, unknown>; readonly additionalProperties: boolean } }
  assert.equal(accounts.additionalProperties.additionalProperties, false)
  assert.deepEqual(Object.keys(accounts.additionalProperties.properties).sort(), ["apiKeyEnv", "credential", "oauth"])
  assert.deepEqual(properties.access, {
    type: "string",
    enum: ["all", "ask-changes", "read-only"],
    default: "all",
    description: "How much the plugin's methods may do.",
  })
  assert.deepEqual(properties.allowUntestedHost, {
    type: "boolean",
    default: false,
    description: "Accepted and has no effect. The plugin starts on any OpenCode version; status reports versions other than 2.6.7 as untested.",
  })
})

test("two aliases resolve to the two MCP servers OpenCode signs in to", () => {
  const plan = accountsOf(manifest, { accounts: { work: {}, personal: {} } })
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.deepEqual(plan.value.accounts.map((account) => account.alias), ["work", "personal"])
  assert.equal(accountName(manifest.plugin.name, "default"), "openrouter")
  assert.equal(accountName(manifest.plugin.name, "work"), "openrouter-work")
  assert.equal(accountName(manifest.plugin.name, "personal"), "openrouter-personal")
})

test("the methods table is the plugin's own nine reads, seven spend pairs and 31 reviewed MCP tools", () => {
  assert.equal(MCP_ROWS.length, 31)
  assert.equal(Object.keys(manifest.methods).length, 54)
  assert.deepEqual([...MCP_ROWS].map((method) => method.slice("mcp:".length)).sort(), [...READS, ...RECIPES, ...WRITES, ...SENDS].sort())
  assert.deepEqual(manifest.methods.status, { class: "read", accounts: "none" })
  assert.deepEqual(manifest.methods.accounts_list, { class: "read", accounts: "none" })
  assert.deepEqual(manifest.methods.probe, { class: "read", accounts: "optional" })
  assert.deepEqual(manifest.methods.credits, { class: "read", accounts: "optional", operations: ["get-credits"] })
  assert.deepEqual(manifest.methods.models, { class: "read", accounts: "optional", operations: ["list-models"] })
  assert.deepEqual(manifest.methods.providers, { class: "read", accounts: "optional", operations: ["list-providers"] })
  assert.deepEqual(manifest.methods.keys, { class: "read", accounts: "optional", operations: ["get-current-key"] })
  assert.deepEqual(manifest.methods.presets, { class: "read", accounts: "optional", operations: ["list-presets"] })
  assert.deepEqual(manifest.methods.batches, { class: "read", accounts: "optional", operations: ["list-batches"] })
  assert.equal(manifest.methods["mcp:*"], undefined)
})

test("every reviewed MCP row names its own tool and takes an account, and none is pinned or eval-hidden", () => {
  for (const tool of [...READS, ...RECIPES, ...WRITES, ...SENDS]) {
    const row = manifest.methods[`mcp:${tool}`]
    assert.ok(row !== undefined, tool)
    assert.deepEqual(row.operations, [tool], tool)
    assert.equal(row.accounts, "optional", tool)
    assert.equal(row.pinned, undefined, tool)
    assert.equal((row as unknown as Record<string, unknown>).agent, undefined, tool)
    assert.equal(row.plans, undefined, tool)
    assert.equal(row.commits, undefined, tool)
  }
})

test("every review keeps its class, and no method carries a stale effect ask", () => {
  for (const tool of READS) assert.equal(manifest.methods[`mcp:${tool}`]?.class, "read", tool)
  for (const tool of RECIPES) {
    assert.equal(manifest.methods[`mcp:${tool}`]?.class, "read", tool)
    assert.equal(manifest.methods[`mcp:${tool}`]?.effect, undefined, tool)
  }
  for (const tool of WRITES) {
    assert.equal(manifest.methods[`mcp:${tool}`]?.class, "write", tool)
    assert.equal(manifest.methods[`mcp:${tool}`]?.effect, undefined, tool)
  }
  for (const tool of SENDS) {
    assert.equal(manifest.methods[`mcp:${tool}`]?.class, "send", tool)
    assert.equal(manifest.methods[`mcp:${tool}`]?.effect, undefined, tool)
  }
  assert.equal(Object.entries(manifest.methods).some(([, item]) => item.effect === "ask"), false)
  assert.equal(manifest.methods["mcp:*"], undefined)
})

test("no billing tool is class read, and every direct billing MCP call keeps its mutating class without stale effect ask", () => {
  for (const tool of BILLING) {
    const item = manifest.methods[`mcp:${tool}`]
    assert.ok(item !== undefined, tool)
    assert.notEqual(item.class, "read", tool)
    assert.equal(item.effect, undefined, tool)
  }
  assert.equal(manifest.methods.plan_decision?.plans, true)
  assert.equal(manifest.methods.commit_decision?.commits, "plan_decision")
  assert.equal(manifest.methods.commit_decision?.effect, undefined)
})

test("the manifest declares no catch-all MCP wildcard row", () => {
  assert.equal(manifest.methods["mcp:*"], undefined)
})

test("the plugin declares six free snapshots, seven bounded spend actions and one bus event", () => {
  assert.deepEqual(manifest.sources.map((source) => source.id), [
    "openrouter.credits",
    "openrouter.models",
    "openrouter.providers",
    "openrouter.keys",
    "openrouter.presets",
    "openrouter.batches",
  ])
  const [credits, models, providers, keys, presets, batches] = manifest.sources
  assert.ok(credits !== undefined && models !== undefined && providers !== undefined && keys !== undefined && presets !== undefined && batches !== undefined)
  assert.equal(credits.category, "work")
  assert.equal(credits.private, true)
  assert.deepEqual(credits.operations, ["get-credits"])
  assert.equal(credits.cost.class, "free")
  assert.equal(credits.maxBytes, 65536)
  assert.equal(credits.scope, undefined)
  assert.equal(credits.params, undefined)
  assert.deepEqual(
    { id: models.id, kind: models.kind, output: models.output, method: models.method, input: models.input, category: models.category, private: models.private, operations: models.operations, cost: models.cost, maxBytes: models.maxBytes },
    { id: "openrouter.models", kind: "snapshot", output: "table", method: "models", input: { source: "models" }, category: "code", private: false, operations: ["list-models"], cost: { class: "free" }, maxBytes: 65536 },
  )
  assert.deepEqual(
    { id: providers.id, kind: providers.kind, output: providers.output, method: providers.method, input: providers.input, category: providers.category, private: providers.private, operations: providers.operations, cost: providers.cost, maxBytes: providers.maxBytes },
    { id: "openrouter.providers", kind: "snapshot", output: "table", method: "providers", input: { source: "providers" }, category: "code", private: false, operations: ["list-providers"], cost: { class: "free" }, maxBytes: 65536 },
  )
  assert.deepEqual(
    { id: keys.id, kind: keys.kind, output: keys.output, method: keys.method, input: keys.input, category: keys.category, private: keys.private, operations: keys.operations, cost: keys.cost, maxBytes: keys.maxBytes },
    { id: "openrouter.keys", kind: "snapshot", output: "table", method: "keys", input: { source: "keys" }, category: "work", private: true, operations: ["get-current-key"], cost: { class: "free" }, maxBytes: 65536 },
  )
  assert.deepEqual(
    { id: presets.id, kind: presets.kind, output: presets.output, method: presets.method, input: presets.input, category: presets.category, private: presets.private, operations: presets.operations, cost: presets.cost, maxBytes: presets.maxBytes },
    { id: "openrouter.presets", kind: "snapshot", output: "list", method: "presets", input: { source: "presets" }, category: "work", private: true, operations: ["list-presets"], cost: { class: "free" }, maxBytes: 65536 },
  )
  assert.deepEqual(
    { id: batches.id, kind: batches.kind, output: batches.output, method: batches.method, input: batches.input, category: batches.category, private: batches.private, operations: batches.operations, cost: batches.cost, maxBytes: batches.maxBytes },
    { id: "openrouter.batches", kind: "snapshot", output: "table", method: "batches", input: { source: "batches" }, category: "work", private: true, operations: ["list-batches"], cost: { class: "free" }, maxBytes: 65536 },
  )
  for (const source of manifest.sources) {
    assert.equal(source.scope, undefined)
    assert.equal(source.params, undefined)
  }
  assert.equal(manifest.actions.length, 7)
  assert.deepEqual(manifest.events, { changed: {} })
})

test("every tool description is one line of at most 300 characters", () => {
  for (const action of manifest.actions) {
    assert.ok(action.description.length <= 300, `${action.id} description is ${action.description.length} characters`)
    assert.equal(action.description.includes("\n"), false, `${action.id} description spans more than one line`)
  }
  for (const [name, handler] of Object.entries(handlersFor(runtimeFor()))) {
    if (handler.description === undefined) continue
    assert.ok(handler.description.length <= 300, `${name} description is ${handler.description.length} characters`)
    assert.equal(handler.description.includes("\n"), false, `${name} description spans more than one line`)
  }
})

test("every action has a title, description, combined effects, explicit irreversibility and titled rendered inputs", () => {
  for (const action of manifest.actions) {
    assert.ok(action.id.startsWith("openrouter."), action.id)
    assert.ok(action.title.length > 0 && action.title.length <= 80, action.id)
    assert.ok(action.description.length > 0 && action.description.length <= 500, action.id)
    assert.equal(action.reversible, false, action.id)
    assert.equal((action as unknown as Record<string, unknown>).undo, undefined, action.id)
    assert.deepEqual(action.effects, ["spend"], action.id)
    assert.notEqual(action.preview, action.commit, action.id)
    const seen = new Set<object>()
    const check = (schema: unknown): void => {
      if (typeof schema !== "object" || schema === null || Array.isArray(schema) || seen.has(schema)) return
      seen.add(schema)
      const record = schema as Record<string, unknown>
      const properties = record.properties
      if (typeof properties === "object" && properties !== null && !Array.isArray(properties)) {
        for (const [key, field] of Object.entries(properties as Record<string, unknown>)) {
          if (typeof field === "object" && field !== null && !Array.isArray(field)) {
            const title = (field as Record<string, unknown>).title
            assert.equal(typeof title, "string", `${action.id} input property ${key} has no title`)
            assert.ok(String(title).trim().length > 0, `${action.id} input property ${key} has an empty title`)
          }
          check(field)
        }
      }
      for (const key of ["items", "additionalProperties", "if", "then", "else"]) check(record[key])
      for (const key of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
        const branches = record[key]
        if (Array.isArray(branches)) for (const branch of branches) check(branch)
      }
      for (const key of ["$defs", "definitions", "dependentSchemas", "patternProperties"]) {
        const branches = record[key]
        if (typeof branches === "object" && branches !== null && !Array.isArray(branches)) {
          for (const branch of Object.values(branches as Record<string, unknown>)) check(branch)
        }
      }
    }
    check(action.input)
  }
})

test("the manifest and the handler table declare the same methods, and no MCP row has a handler", () => {
  const handlers = handlersFor(runtimeFor())
  const entries = methodEntries(manifest, handlers)
  const declared = Object.keys(manifest.methods).filter((method) => !method.startsWith("mcp:"))
  assert.deepEqual(entries.map((entry) => entry.name).sort(), declared.sort())
  for (const method of Object.keys(manifest.methods)) {
    if (method.startsWith("mcp:")) assert.equal(handlers[method], undefined, method)
  }
})

test("the package has only the manifest's own keys and a dev-only dependency set", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as Record<string, unknown>
  assert.deepEqual(Object.keys(pkg).sort(), [
    "bugs",
    "capabilities",
    "description",
    "devDependencies",
    "engines",
    "exports",
    "files",
    "homepage",
    "keywords",
    "license",
    "name",
    "overrides",
    "private",
    "repository",
    "scripts",
    "type",
    "version",
  ])
  assert.equal(pkg.private, true)
  assert.equal(typeof pkg.description, "string")
  assert.ok((pkg.description as string).length <= 120, "the description is 120 characters or fewer")
  assert.equal((pkg.description as string).endsWith("."), false, "the description has no trailing full stop")
  for (const key of ["dependencies", "peerDependencies", "optionalDependencies", "bundleDependencies"]) {
    assert.equal(pkg[key], undefined, key)
  }
  const scripts = pkg.scripts as Record<string, string>
  for (const lifecycle of ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack", "prepublishOnly"]) {
    assert.equal(scripts[lifecycle], undefined, lifecycle)
  }
})
