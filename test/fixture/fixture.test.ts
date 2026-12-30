/**
 * The conformance recording: what the plugin answers for two synthetic OpenRouter accounts.
 *
 * The kit replays `fixtures/conformance.json`; this test is what proves it, so the recording and the code cannot drift.
 * Run `npm run fixtures` to rewrite it. Every model slug, id and URL is an example, and no request leaves the machine.
 *
 * The grant cases are signed test data, not a credential: a fresh Ed25519 key pair is made for the recording, only its
 * public key is written, and the private one is dropped. They prove the verifier, which the kit replays by itself.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { accountsOf, resolveAccount } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { verifyGrant, type GrantRequest } from "@we-the-rebel-alliance/plugin-contract/grant"
import { manifest, packageName } from "../../src/manifest.ts"
import { OPTIONS, run, runtimeFor } from "../support/handlers.ts"

/** One recorded action: the preview's answer, and the commit's own. */
interface RecordedAction {
  readonly id: string
  readonly preview: { readonly answer: Record<string, unknown> }
  readonly commit: { readonly answer: Record<string, unknown> }
}

/** One recorded grant case, as the fixture holds it. */
interface GrantCase {
  readonly name: string
  readonly token: string
  readonly input: unknown
  readonly request: Record<string, unknown>
  readonly store: { readonly used: readonly string[] }
  readonly expect: { readonly ok: boolean; readonly code?: string }
}

interface Fixture {
  readonly plugin: string
  readonly namespace: string
  readonly accounts: {
    readonly real: boolean
    readonly aliases: readonly string[]
    readonly required: { readonly method: string; readonly code: string }
    readonly unknown: { readonly method: string; readonly account: string; readonly code: string }
  }
  readonly sources: Readonly<Record<string, { readonly snapshot?: { readonly answer: Record<string, unknown> }; readonly probe?: { readonly answer: Record<string, unknown> } }>>
  readonly events: { readonly emitted: readonly string[]; readonly status?: unknown }
  readonly actions: readonly RecordedAction[]
  readonly grants: { readonly publicKey: string; readonly cases: readonly GrantCase[] }
}

const fixture = JSON.parse(readFileSync(new URL("../../fixtures/conformance.json", import.meta.url), "utf8")) as Fixture

const plan = accountsOf(manifest, OPTIONS)
if (!plan.ok) throw new Error(plan.problems.join("; "))

test("the fixture was recorded for this package and the manifest's namespace line", () => {
  assert.equal(fixture.plugin, packageName)
  assert.equal(fixture.namespace, manifest.plugin.summary)
  assert.equal(fixture.accounts.real, true)
})

test("the recorded aliases are the two the options declare", () => {
  assert.deepEqual(fixture.accounts.aliases, plan.value.accounts.map((account) => account.alias))
})

test("the recorded ACCOUNT_REQUIRED and ACCOUNT_UNKNOWN cases are what the accounts module answers", () => {
  const required = resolveAccount(plan.value.accounts, {})
  assert.equal(required.ok, false)
  if (!required.ok) assert.equal(required.code, fixture.accounts.required.code)
  assert.equal(fixture.accounts.required.method, "probe")

  const unknown = resolveAccount(plan.value.accounts, { account: fixture.accounts.unknown.account })
  assert.equal(unknown.ok, false)
  if (!unknown.ok) assert.equal(unknown.code, fixture.accounts.unknown.code)
  assert.equal(fixture.accounts.unknown.method, "probe")
})

test("probe answers the recorded identity for both aliases", async () => {
  for (const alias of fixture.accounts.aliases) {
    const answer = (await run(runtimeFor(), "probe", {}, alias)) as { account: string; owner: { id: string; label: string; verified: boolean }; trust: string }
    assert.equal(answer.account, alias)
    assert.equal(answer.owner.id, `mcp:openrouter-${alias}`)
    assert.equal(answer.owner.label, `OpenRouter (${alias})`)
    assert.equal(answer.owner.verified, false)
    assert.equal(answer.trust, "untrusted")
  }
})

test("the fixture records exactly the bus events the manifest declares", () => {
  assert.deepEqual([...fixture.events.emitted].sort(), Object.keys(manifest.events).sort())
})

test("the recorded status is what the status handler answers today", async () => {
  assert.ok(fixture.events.status !== undefined, "fixtures/conformance.json records no status answer")
  assert.deepEqual(await run(runtimeFor(), "status", {}), fixture.events.status)
})

test("the fixture records a preview and a commit for every non-local action", () => {
  const declared = manifest.actions.filter((action) => !action.effects.includes("local")).map((action) => action.id)
  assert.deepEqual(fixture.actions.map((item) => item.id).sort(), declared.sort())
  for (const item of fixture.actions) {
    assert.equal(item.preview.answer.trust, "untrusted", item.id)
    assert.ok(item.preview.answer.output !== undefined, item.id)
    const changes = item.preview.answer.changes
    assert.ok(Array.isArray(changes) && changes.length >= 1, item.id)
    for (const line of changes as readonly string[]) assert.ok(line.length <= 500, `${item.id}: ${line.length} characters`)
  }
})

test("every recorded source answers its snapshot and a probe, and both carry the untrusted mark", async () => {
  for (const source of manifest.sources) {
    const recorded = fixture.sources[source.id]
    assert.ok(recorded?.snapshot !== undefined, `${source.id} snapshot is recorded`)
    assert.equal(recorded.snapshot.answer.trust, "untrusted", source.id)
    assert.equal(recorded.snapshot.answer.account, "work", source.id)
    assert.ok(recorded.probe !== undefined, `${source.id} probe is recorded`)
    assert.equal(recorded.probe.answer.trust, "untrusted", source.id)
    assert.equal(recorded.probe.answer.account, "work", source.id)
  }
})

test("every recorded grant case verifies or is refused exactly as recorded", async () => {
  assert.match(fixture.grants.publicKey, /^-----BEGIN PUBLIC KEY-----/)
  assert.deepEqual(fixture.grants.cases.map((item) => item.name), ["valid", "wrong audience", "replayed", "expired", "digest mismatch"])
  for (const item of fixture.grants.cases) {
    const used = new Set(item.store.used)
    const request: GrantRequest = {
      grant: item.token,
      input: item.input,
      act: String(item.request.act),
      actions: item.request.actions as Record<string, "required" | "optional">,
      keys: { keys: { host_2026_12: fixture.grants.publicKey } },
      audience: String(item.request.audience),
      consumer: String(item.request.consumer),
      capability: String(item.request.capability),
      account: String(item.request.account),
      scope: item.request.scope as Record<string, string | readonly string[]>,
      manifest: String(item.request.manifest),
      now: Number(item.request.now),
      store: {
        consume: async (claims) => {
          if (used.has(claims.jti)) return false
          used.add(claims.jti)
          return true
        },
      },
    }
    const outcome = await verifyGrant(request)
    if (item.expect.ok) assert.equal(outcome.ok, true, item.name)
    else {
      assert.equal(outcome.ok, false, item.name)
      if (!outcome.ok) assert.equal(outcome.code, item.expect.code, item.name)
    }
  }
})

test("the recorded grants name only acts the manifest declares", () => {
  for (const item of fixture.grants.cases) {
    assert.ok(manifest.actions.some((action) => action.id === String(item.request.act)), item.name)
  }
})
