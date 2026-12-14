/**
 * The account events of contract §19: one recorder per handler table, and every status list gives it its accounts.
 *
 * A ready account is signed in, a ready account that needs a sign-in is signed out, and a state that repeats writes
 * nothing. The recorder is the handler table's, so the calls below keep the one handler and see its state across them.
 */
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, test } from "node:test"
import { handlersFor } from "../../src/handlers/index.ts"
import { version as VERSION } from "../../src/manifest.ts"
import type { McpServerEntry } from "../../src/provider/mcp.ts"
import { callFor, entry, runtimeFor } from "../support/handlers.ts"

interface EventLine {
  readonly type: string
  readonly source: string
  readonly traceparent?: string
  readonly tracestate?: string
  readonly data: Readonly<Record<string, unknown>>
}

/** Every complete line of the plugin's default event log under `home`. */
function events(home: string): EventLine[] {
  const text = readFileSync(join(home, "opencode", "plugin-data", "openrouter", "events.jsonl"), "utf8")
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as EventLine)
}

let home: string
let previous: string | undefined

beforeEach(() => {
  previous = process.env["XDG_DATA_HOME"]
  home = mkdtempSync(join(tmpdir(), "openrouter-telemetry-"))
  process.env["XDG_DATA_HOME"] = home
})

afterEach(() => {
  if (previous === undefined) delete process.env["XDG_DATA_HOME"]
  else process.env["XDG_DATA_HOME"] = previous
  rmSync(home, { recursive: true, force: true })
})

test("an account that changes state writes its one event, and a state that repeats writes none", async () => {
  const servers: McpServerEntry[] = [entry("work"), entry("personal")]
  const handler = handlersFor(runtimeFor(servers)).status
  assert.ok(handler !== undefined)

  // Both accounts are ready: each is signed in, once.
  await handler.run({}, callFor("work"))
  assert.deepEqual(
    events(home).map((event) => [event.type, event.data["account"], event.data["state"]]),
    [
      ["account.signed_in@1", "work", "ready"],
      ["account.signed_in@1", "personal", "ready"],
    ],
  )

  // The same status again writes nothing.
  await handler.run({}, callFor("work"))
  assert.equal(events(home).length, 2)

  // One account loses its sign-in: one sign-out event, and the account that stayed ready writes none.
  servers.splice(0, servers.length, entry("work"), entry("personal", "needs_auth", "sign in again"))
  await handler.run({}, callFor("work"))
  assert.deepEqual(
    events(home).map((event) => [event.type, event.data["account"], event.data["state"]]),
    [
      ["account.signed_in@1", "work", "ready"],
      ["account.signed_in@1", "personal", "ready"],
      ["account.signed_out@1", "personal", "needs_sign_in"],
    ],
  )
})

test("the event names the plugin and the version it runs as, and carries only catalogue fields", async () => {
  const handler = handlersFor(runtimeFor()).status
  assert.ok(handler !== undefined)
  await handler.run({}, callFor("work"))

  for (const event of events(home)) {
    // The source names the plugin, the version it runs as and the deployment the host gives it.
    assert.equal(event.source, `plugin://openrouter/${VERSION}`)
    // A ready account carries its alias and state as metadata; no owner label, profile or credential reaches the line.
    assert.deepEqual(Object.keys(event.data).sort(), ["account", "state"])
  }
})

test("an account event continues the call's trace instead of starting a root one", async () => {
  const handler = handlersFor(runtimeFor()).status
  assert.ok(handler !== undefined)
  const call = callFor("work")
  await handler.run({}, call)

  const lines = events(home)
  assert.ok(lines.length > 0)
  for (const event of lines) {
    assert.equal(event.traceparent, call.traceparent, "an account event does not continue the call's trace")
    assert.equal(event.tracestate, call.tracestate, "an account event does not carry the call's tracestate")
  }
})
