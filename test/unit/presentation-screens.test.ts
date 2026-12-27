/**
 * Connection screen fixtures for neutral and alternate deployment brands, requested versus verified scopes, and a
 * wrong-account observation. No provider sign-in page, credential or real account is involved.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { parsePresentation, connectionPage, connectionView, type ConnectionInput, type ConnectionTarget } from "@we-the-rebel-alliance/plugin-contract/presentation"
import { manifest } from "../../src/manifest.ts"

interface ScreenCase {
  readonly name: string
  readonly stage: ConnectionInput["stage"]
  readonly account?: string
  readonly scopes?: readonly string[]
  readonly target?: "target" | "wrongAccountTarget"
  readonly observation?: {
    readonly target: "target" | "wrongAccountTarget"
    readonly state: "ready" | "needs_sign_in" | "error"
    readonly grantedScopes: readonly string[]
  }
  readonly expect: {
    readonly stage: ConnectionInput["stage"]
    readonly access: readonly { readonly scope: string; readonly description: string }[]
  }
}

interface ScreenFixture {
  readonly provenance: string
  readonly target: ConnectionTarget
  readonly wrongAccountTarget: ConnectionTarget
  readonly brands: {
    readonly neutral: null
    readonly alternate: { readonly name: string; readonly accent: string }
  }
  readonly cases: readonly ScreenCase[]
}

const root = new URL("../../", import.meta.url)
const fixture = JSON.parse(readFileSync(new URL("fixtures/beta/screens.json", root), "utf8")) as ScreenFixture
const rawPresentation = readFileSync(new URL("presentation.v1.json", root), "utf8")
const presentation = parsePresentation(JSON.parse(rawPresentation), manifest)
const rootDir = new URL("../../", import.meta.url).pathname
const providerIcon = `data:image/png;base64,${readFileSync(`${rootDir}assets/icon-128.png`).toString("base64")}`

test("the production presentation sidecar is neutral and matches the manifest", () => {
  assert.equal(fixture.provenance, "synthetic")
  assert.equal(presentation.schemaVersion, 1)
  assert.equal(presentation.provider.id, manifest.plugin.name)
  assert.equal(presentation.provider.label, manifest.plugin.title)
  assert.equal(presentation.connection?.scopeDescriptions, undefined, "no invented provider scope dictionary")
  assert.equal(rawPresentation.includes(fixture.brands.alternate.name), false, "production sidecar carries no deployment brand")
  assert.throws(() => parsePresentation({ ...presentation, provider: { ...presentation.provider, label: "Another product" } }, manifest))
})

test("neutral and alternate brands render the synthetic review, verified, denied and recovery screens", () => {
  const targets = { target: fixture.target, wrongAccountTarget: fixture.wrongAccountTarget }
  for (const [brandName, fixtureBrand] of Object.entries(fixture.brands) as readonly [string, typeof fixture.brands.neutral | typeof fixture.brands.alternate][]) {
    for (const item of fixture.cases) {
      const target = item.target === undefined ? undefined : targets[item.target]
      const observation =
        item.observation === undefined
          ? undefined
          : {
              target: targets[item.observation.target],
              state: item.observation.state,
              grantedScopes: item.observation.grantedScopes,
            }
      const input: ConnectionInput = {
        presentation,
        providerIcon,
        providerBackground: "either",
        stage: item.stage,
        ...(fixtureBrand === null ? {} : { brand: fixtureBrand }),
        ...(item.account === undefined ? {} : { account: item.account }),
        ...(item.scopes === undefined ? {} : { scopes: item.scopes }),
        ...(target === undefined ? {} : { target }),
        ...(observation === undefined ? {} : { observation }),
      }
      const view = connectionView(input)
      assert.equal(view.stage, item.expect.stage, `${brandName}: ${item.name}`)
      assert.deepEqual(view.access, item.expect.access, `${brandName}: ${item.name}`)
      assert.equal(view.provider, presentation.provider.label)

      const page = connectionPage(input)
      if (fixtureBrand === null) {
        assert.equal(page.includes(fixture.brands.alternate.name), false, `neutral page leaked a brand for ${item.name}`)
      } else {
        assert.ok(page.includes(fixtureBrand.name), `alternate page has no brand for ${item.name}`)
        assert.ok(page.includes(`--accent:${fixtureBrand.accent}`), `alternate page has no accent for ${item.name}`)
      }
      if (item.name.includes("verified granted scopes")) {
        assert.equal(view.access.some((entry) => entry.scope === "generation:write"), false, "unverified requested scope leaked")
        assert.ok(page.includes("Granted access (1)"), "connected screen labels verified access as granted")
      }
      if (item.name.includes("requested scopes")) {
        assert.ok(page.includes("Requested access (2)"), "review screen labels requested access")
        assert.ok(page.includes("catalogue:read"), "unknown requested scope stays visible verbatim")
      }
    }
  }
})
