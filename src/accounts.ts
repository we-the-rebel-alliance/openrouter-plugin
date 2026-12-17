/**
 * The account wiring for the `mcp` mechanism: one OpenRouter MCP server per alias, through the contract's `accounts`
 * module, plus per-alias disconnect/revoke cleanup and `openrouter-api-key` revoke hook.
 *
 * OpenCode holds the credentials and keys OAuth per MCP server, named `openrouter` for `default` and
 * `openrouter-<alias>` for every other alias. An alias can sign in via OpenCode OAuth (with optional remote-host
 * `redirect_uri` / `callback_port` / `auth_server_metadata_url` overrides), via the `/connect` long-lived API key
 * method (`openrouter-api-key`, which stores a non-expiring Bearer key with `expires: 0` that survives VM hibernation),
 * or headlessly via `accounts.<alias>.credential` / `accounts.<alias>.apiKeyEnv`.
 */
import type { Plugin } from "@opencode/plugin"
import { accountName, accountsOf, registerAccounts, type AccountProfile, type AccountsRegistration } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { resolveCredential } from "@we-the-rebel-alliance/plugin-contract/credentials"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { serverConfig, type OAuthOverrides } from "./provider/mcp.ts"

/** The `/connect` method id for a pasted long-lived OpenRouter API key. */
export const API_KEY_METHOD_ID = "openrouter-api-key"

/** The context part registration needs: the two transforms, plus optional `mcp.list`, `integration.connection` and `event.subscribe`. */
export type AccountsContext = Pick<Plugin.Context, "integration" | "mcp"> & {
  readonly integration: Pick<Plugin.Context["integration"], "transform"> & {
    readonly connection?: {
      readonly active: (integrationID: string) => Promise<{ readonly type: string; readonly id?: string; readonly label?: string } | undefined>
    }
  }
  readonly mcp: Pick<Plugin.Context["mcp"], "transform"> & Partial<Pick<Plugin.Context["mcp"], "list">>
  readonly event?: Pick<Plugin.Context["event"], "subscribe"> | undefined
}

/** Non-secret per-alias summary returned by `accounts_list`. */
export interface AccountListEntry {
  readonly account: string
  readonly server: string
  readonly integrationID?: string
  readonly credentialID?: string
  readonly label?: string
  readonly active: boolean
}

/** Account registration result with per-alias `revoke` and background-watcher disposer. */
export interface OpenRouterAccountsRegistration extends AccountsRegistration {
  revoke(alias: string): Promise<void>
  readonly dispose: () => Promise<void>
}

interface RegisterHooks {
  readonly onRevoke?: (alias: string) => void | Promise<void>
}

const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/
const OAUTH_KEYS = new Set(["redirect_uri", "callback_port", "auth_server_metadata_url"])
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"])
const MAX_METADATA_URL_LENGTH = 2048
const STARTUP_POLL_MS = 250
const STARTUP_WINDOW_MS = 10_000
const RESUBSCRIBE_MS = 5_000
const WATCHED_EVENTS = ["integration.updated", "mcp.status.changed", "credential.updated", "credential.switched"] as const

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isPort = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535

function invalidOption(field: string, detail: string, next: string): Error {
  return new Error(`OPTIONS_INVALID: ${field} ${detail}. Next step: ${next}`)
}

function redirectProblem(value: string): string | undefined {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "must be a valid URL"
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "must use http: or https:"
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    return "must use localhost, 127.0.0.1 or [::1] with http:"
  }
  if (url.protocol === "http:" && url.port === "") return "must include an explicit port with http:"
  if (url.username !== "" || url.password !== "") return "must not include credentials"
  if (value.includes("?") || value.includes("#")) return "must not include a query or fragment"
  return undefined
}

function metadataUrlProblem(value: string): string | undefined {
  if (value.length > MAX_METADATA_URL_LENGTH) return `must be at most ${MAX_METADATA_URL_LENGTH} characters`
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "must be a valid URL"
  }
  if (url.protocol !== "https:") return "must use https:"
  if (url.username !== "" || url.password !== "") return "must not include credentials"
  if (value.includes("#")) return "must not include a fragment"
  return undefined
}

function parseOAuthOverrides(raw: unknown, prefix: string, checkConsistency: boolean): OAuthOverrides | undefined {
  if (raw === undefined) return undefined
  if (!plain(raw)) throw invalidOption(prefix, "is not an object", `Set ${prefix} to an object such as { "redirect_uri": "https://..." }.`)
  for (const key of Object.keys(raw)) {
    if (!OAUTH_KEYS.has(key)) throw invalidOption(`${prefix}.${key}`, "is not an oauth option", "Remove it. Supported keys are redirect_uri, callback_port, auth_server_metadata_url.")
  }
  const redirectUriRaw = raw.redirect_uri
  let redirectUri: string | undefined
  if (redirectUriRaw !== undefined) {
    if (typeof redirectUriRaw !== "string") throw invalidOption(`${prefix}.redirect_uri`, "must be a string", "Set redirect_uri to a valid https: or loopback http: URL.")
    const trimmed = redirectUriRaw.trim()
    const problem = redirectProblem(trimmed)
    if (problem !== undefined) throw invalidOption(`${prefix}.redirect_uri`, problem, "Use an https: redirect URL with callback_port, or a loopback http: URL with a port.")
    redirectUri = trimmed
  }
  const callbackPortRaw = raw.callback_port
  let callbackPort: number | undefined
  if (callbackPortRaw !== undefined) {
    if (!isPort(callbackPortRaw)) throw invalidOption(`${prefix}.callback_port`, "must be a whole number from 1 to 65535", "Set callback_port to the local port that receives the forwarded callback.")
    callbackPort = callbackPortRaw
  }
  const metadataRaw = raw.auth_server_metadata_url
  let authServerMetadataUrl: string | undefined
  if (metadataRaw !== undefined) {
    if (typeof metadataRaw !== "string") throw invalidOption(`${prefix}.auth_server_metadata_url`, "must be a string", "Set auth_server_metadata_url to an https: OAuth metadata URL.")
    const trimmed = metadataRaw.trim()
    const problem = metadataUrlProblem(trimmed)
    if (problem !== undefined) throw invalidOption(`${prefix}.auth_server_metadata_url`, problem, "Set auth_server_metadata_url to a valid https: URL.")
    authServerMetadataUrl = trimmed
  }
  if (checkConsistency) checkMergedOAuth(redirectUri, callbackPort, prefix)
  return {
    ...(redirectUri === undefined ? {} : { redirectUri }),
    ...(callbackPort === undefined ? {} : { callbackPort }),
    ...(authServerMetadataUrl === undefined ? {} : { authServerMetadataUrl }),
  }
}

function checkMergedOAuth(redirectUri: string | undefined, callbackPort: number | undefined, prefix: string): void {
  if (redirectUri === undefined) return
  const hosted = new URL(redirectUri).protocol === "https:"
  if (hosted && callbackPort === undefined) {
    throw invalidOption(`${prefix}.callback_port`, "must be set with an https: redirect_uri", "Set callback_port to the local port your proxy forwards the redirect to.")
  }
  if (!hosted && callbackPort !== undefined) {
    throw invalidOption(`${prefix}.callback_port`, "applies only to an https: redirect_uri", "Remove callback_port: a loopback redirect already names its port.")
  }
}

/** Validate top-level OpenRouter plugin options (`oauth`, etc.). */
export function readOpenRouterOptions(options: Readonly<Record<string, unknown>> = {}): { readonly oauth?: OAuthOverrides } {
  const oauth = parseOAuthOverrides(options.oauth, "options.oauth", true)
  return { ...(oauth === undefined ? {} : { oauth }) }
}

/** Resolve one alias's static/env OpenRouter API key, if configured via `credential` or `apiKeyEnv`. */
function resolveAliasApiKey(
  profile: AccountProfile,
  env: Readonly<Record<string, string | undefined>>,
): { readonly kind: "none" } | { readonly kind: "key"; readonly secret: string } | { readonly kind: "problem"; readonly message: string } {
  const fields = profile.profile ?? {}
  const hasCredential = fields.credential !== undefined
  const hasApiKeyEnv = fields.apiKeyEnv !== undefined
  const hasOAuth = fields.oauth !== undefined

  if (hasOAuth && (hasCredential || hasApiKeyEnv)) {
    throw invalidOption(
      `options.accounts.${profile.alias}`,
      "cannot set both oauth overrides and an API key credential",
      "Keep either credential/apiKeyEnv for API-key auth or oauth for browser OAuth.",
    )
  }

  if (hasCredential) {
    const resolved = resolveCredential(profile, env)
    if (!resolved.ok) {
      return { kind: "problem", message: resolved.problems[0] ?? `accounts.${profile.alias}.credential is invalid` }
    }
    if (resolved.value !== undefined) {
      return { kind: "key", secret: resolved.value.secret }
    }
  }

  if (hasApiKeyEnv) {
    const rawVar = fields.apiKeyEnv
    const name = typeof rawVar === "string" ? rawVar.trim() : ""
    if (!ENV_NAME.test(name)) {
      throw invalidOption(
        `options.accounts.${profile.alias}.apiKeyEnv`,
        "must be an environment variable name",
        "Set apiKeyEnv to a variable name such as OPENROUTER_API_KEY, never to the key itself.",
      )
    }
    const secret = env[name]?.trim()
    if (secret === undefined || secret === "") {
      return {
        kind: "problem",
        message: `NEEDS_SIGN_IN: ${profile.alias} requires environment variable ${name}. Next step: Set ${name} to an OpenRouter API key (sk-or-v1-...) and restart OpenCode.`,
      }
    }
    return { kind: "key", secret }
  }

  return { kind: "none" }
}

function mergeOAuth(globalOAuth: OAuthOverrides | undefined, aliasOAuth: OAuthOverrides | undefined, alias: string): OAuthOverrides | undefined {
  if (globalOAuth === undefined && aliasOAuth === undefined) return undefined
  const redirectUri = aliasOAuth?.redirectUri ?? globalOAuth?.redirectUri
  const authServerMetadataUrl = aliasOAuth?.authServerMetadataUrl ?? globalOAuth?.authServerMetadataUrl
  let callbackPort: number | undefined
  if (aliasOAuth?.callbackPort !== undefined) {
    callbackPort = aliasOAuth.callbackPort
  } else if (aliasOAuth?.redirectUri !== undefined && new URL(aliasOAuth.redirectUri).protocol === "http:") {
    callbackPort = undefined
  } else {
    callbackPort = globalOAuth?.callbackPort
  }
  checkMergedOAuth(redirectUri, callbackPort, `options.accounts.${alias}.oauth`)
  return {
    ...(redirectUri === undefined ? {} : { redirectUri }),
    ...(callbackPort === undefined ? {} : { callbackPort }),
    ...(authServerMetadataUrl === undefined ? {} : { authServerMetadataUrl }),
  }
}

interface IntegrationEditor {
  get(id: string): { readonly id: string; name: string } | undefined
  method: {
    list(id: string): readonly { readonly id: string; readonly type: string }[]
    update(input: Readonly<Record<string, unknown>>): void
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener("abort", done, { once: true })
  })
}

async function forEachEvent(
  subscribe: Plugin.Context["event"]["subscribe"],
  types: readonly ("integration.updated" | "mcp.status.changed" | "credential.updated" | "credential.switched")[],
  signal: AbortSignal,
  handle: (event: unknown) => void,
): Promise<void> {
  const iterator = subscribe({ types: [...types], signal })[Symbol.asyncIterator]()
  let stop = () => {}
  const aborted = new Promise<undefined>((resolve) => {
    stop = () => resolve(undefined)
  })
  signal.addEventListener("abort", stop, { once: true })
  try {
    while (!signal.aborted) {
      const result = await Promise.race([iterator.next(), aborted])
      if (!result || result.done) return
      handle(result.value)
    }
  } finally {
    signal.removeEventListener("abort", stop)
    void iterator.return?.()?.catch(() => undefined)
  }
}

function attachApiKeySignIn(
  context: AccountsContext,
  aliases: readonly string[],
  onAliasRevoke: (alias: string) => Promise<void>,
): () => Promise<void> {
  const mcpList = context.mcp.list?.bind(context.mcp)
  if (mcpList === undefined || aliases.length === 0) return async () => undefined

  const stopped = new AbortController()
  const attached = new Map<string, { readonly id: string; dispose: () => Promise<void> }>()

  const attachAlias = async (alias: string): Promise<void> => {
    const server = accountName("openrouter", alias)
    let id: string | undefined
    try {
      id = (await mcpList()).data.find((entry) => entry.name === server)?.integrationID
    } catch {
      return
    }
    if (id === undefined || stopped.signal.aborted) return
    if (attached.get(alias)?.id === id) return

    const registration = (await context.integration.transform((raw: unknown) => {
      const editor = raw as IntegrationEditor
      if (editor.get(id) === undefined) return
      if (editor.method.list(id).some((method) => method.id === API_KEY_METHOD_ID)) return
      editor.method.update({
        integrationID: id,
        method: {
          id: API_KEY_METHOD_ID,
          type: "oauth",
          label: "OpenRouter API key (does not expire)",
        },
        authorize: async () => ({
          url: "https://openrouter.ai/settings/keys",
          instructions: "Create or copy an OpenRouter API key (sk-or-v1-...), then paste it here. It stays valid across VM hibernation.",
          mode: "code",
          callback: async (code: string) => {
            const key = code.trim()
            if (key === "" || /\s/.test(key)) {
              throw new Error("INPUT_INVALID: The OpenRouter API key cannot be empty or contain spaces. Next step: Paste a valid OpenRouter API key (sk-or-v1-...).")
            }
            return {
              type: "oauth",
              methodID: API_KEY_METHOD_ID,
              access: key,
              refresh: "",
              expires: 0,
              metadata: { tokenType: "Bearer", authMode: "api-key" },
            }
          },
        }),
        revoke: async () => {
          await onAliasRevoke(alias)
        },
      })
    })) as { dispose?: () => Promise<void> } | undefined

    const previous = attached.get(alias)
    attached.set(alias, { id, dispose: () => registration?.dispose?.() ?? Promise.resolve() })
    await previous?.dispose().catch(() => undefined)
  }

  let running: Promise<void> | undefined
  let rerun = false
  const schedule = (): Promise<void> => {
    if (running) {
      rerun = true
      return running
    }
    running = (async () => {
      do {
        rerun = false
        for (const alias of aliases) {
          if (stopped.signal.aborted) return
          await attachAlias(alias).catch(() => undefined)
        }
      } while (rerun)
    })().finally(() => {
      running = undefined
    })
    return running
  }

  const subscribe = context.event?.subscribe
  const listen = subscribe
    ? (async () => {
        while (!stopped.signal.aborted) {
          await forEachEvent(subscribe, ["integration.updated"], stopped.signal, () => void schedule()).catch(() => undefined)
          if (!stopped.signal.aborted) void schedule()
          await wait(RESUBSCRIBE_MS, stopped.signal)
        }
      })()
    : Promise.resolve()

  const startup = (async () => {
    const until = Date.now() + STARTUP_WINDOW_MS
    while (!stopped.signal.aborted && Date.now() < until) {
      await schedule()
      await wait(STARTUP_POLL_MS, stopped.signal)
    }
  })()

  return async () => {
    stopped.abort()
    await Promise.allSettled([startup, listen])
    for (const entry of attached.values()) await entry.dispose().catch(() => undefined)
  }
}

/** Read one alias's non-secret connection details without mutating active credentials. */
export async function accountDetailsFor(context: AccountsContext, alias: string): Promise<AccountListEntry> {
  const server = accountName("openrouter", alias)
  const entry = (await context.mcp.list?.().catch(() => ({ data: [] })))?.data.find((candidate) => candidate.name === server)
  const integrationID = typeof entry?.integrationID === "string" && entry.integrationID !== "" ? entry.integrationID : undefined
  let credentialID: string | undefined
  let label: string | undefined
  if (integrationID !== undefined && context.integration.connection !== undefined) {
    const activeConn = await context.integration.connection.active(integrationID).catch(() => undefined)
    if (activeConn?.type === "credential") {
      if (typeof activeConn.id === "string" && activeConn.id !== "") credentialID = activeConn.id
      if (typeof activeConn.label === "string" && activeConn.label.trim() !== "") {
        label = activeConn.label.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200)
      }
    }
  }
  return {
    account: alias,
    server,
    ...(integrationID === undefined ? {} : { integrationID }),
    ...(credentialID === undefined ? {} : { credentialID }),
    ...(label === undefined ? {} : { label }),
    active: entry?.status.status === "connected",
  }
}

/** Register one vendor MCP server per alias, wire per-alias revoke cleanup, and return what was registered. */
export async function registerOpenRouterAccounts(
  context: AccountsContext,
  manifest: Manifest,
  options: Readonly<Record<string, unknown>>,
  env: Readonly<Record<string, string | undefined>> = process.env,
  hooks: RegisterHooks = {},
): Promise<OpenRouterAccountsRegistration> {
  const parsed = readOpenRouterOptions(options)
  const plan = accountsOf(manifest, options)
  if (!plan.ok) {
    return {
      mechanism: manifest.accounts?.via,
      accounts: [],
      problems: plan.problems,
      revoke: async () => undefined,
      dispose: async () => undefined,
    }
  }

  const allAliases = plan.value.accounts.map((account) => account.alias)
  const lastState = new Map<string, { readonly connected: boolean; readonly credentialID?: string }>()
  const serverToAlias = new Map<string, string>(allAliases.map((alias) => [accountName(manifest.plugin.name, alias), alias]))

  const revoke = async (alias: string): Promise<void> => {
    if (!allAliases.includes(alias)) return
    lastState.delete(alias)
    await hooks.onRevoke?.(alias)
  }

  const configs = new Map<string, Readonly<Record<string, unknown>>>()
  const validProfiles: Record<string, Readonly<Record<string, unknown>>> = {}
  const oauthAliases: string[] = []
  const problems: string[] = []

  for (const profile of plan.value.accounts) {
    const aliasOAuth = parseOAuthOverrides(profile.profile?.oauth, `options.accounts.${profile.alias}.oauth`, false)
    const key = resolveAliasApiKey(profile, env)
    if (key.kind === "problem") {
      problems.push(key.message)
      continue
    }
    if (key.kind === "key") {
      configs.set(profile.alias, serverConfig({ apiKey: key.secret }))
    } else {
      const merged = mergeOAuth(parsed.oauth, aliasOAuth, profile.alias)
      configs.set(profile.alias, serverConfig(merged === undefined ? {} : { oauth: merged }))
      oauthAliases.push(profile.alias)
    }
    if (profile.profile !== undefined) validProfiles[profile.alias] = profile.profile
  }

  if (configs.size === 0) {
    return {
      mechanism: plan.value.mechanism,
      accounts: [],
      problems,
      revoke,
      dispose: async () => undefined,
    }
  }

  const registrationOptions: Readonly<Record<string, unknown>> = options.accounts === undefined ? {} : { accounts: validProfiles }

  const registration = await registerAccounts(context, {
    manifest,
    options: registrationOptions,
    server: (account: AccountProfile) => configs.get(account.alias) ?? serverConfig(),
  })

  const disposeApiKeySignIn = attachApiKeySignIn(context, oauthAliases, revoke)

  const checkAlias = async (alias: string): Promise<void> => {
    if (context.mcp.list === undefined) return
    const name = accountName(manifest.plugin.name, alias)
    const entry = (await context.mcp.list().catch(() => undefined))?.data.find((item) => item.name === name)
    if (entry === undefined) return
    const connected = entry.status.status === "connected"
    let credentialID: string | undefined
    if (entry.integrationID !== undefined && context.integration.connection !== undefined) {
      const active = await context.integration.connection.active(entry.integrationID).catch(() => undefined)
      if (active?.type === "credential" && typeof active.id === "string" && active.id !== "") {
        credentialID = active.id
      }
    }
    const previous = lastState.get(alias)
    lastState.set(alias, { connected, ...(credentialID === undefined ? {} : { credentialID }) })
    if (previous === undefined) return
    const disconnected = previous.connected && (entry.status.status === "needs_auth" || !connected)
    const credentialDropped = previous.credentialID !== undefined && credentialID === undefined
    const credentialReplaced = previous.credentialID !== undefined && credentialID !== undefined && previous.credentialID !== credentialID
    if (disconnected || credentialDropped || credentialReplaced) {
      await hooks.onRevoke?.(alias)
    }
  }

  const stopped = new AbortController()
  let watchTask: Promise<void> | undefined
  const subscribe = context.event?.subscribe
  if (subscribe !== undefined && context.mcp.list !== undefined && allAliases.length > 0) {
    watchTask = (async () => {
      try {
        for (const alias of allAliases) {
          if (stopped.signal.aborted) break
          await checkAlias(alias).catch(() => undefined)
        }
        await forEachEvent(subscribe, WATCHED_EVENTS, stopped.signal, (event) => {
          const fired = event as { readonly type?: string; readonly data?: { readonly server?: string } }
          if (fired.type === "mcp.status.changed" && fired.data?.server !== undefined) {
            const alias = serverToAlias.get(fired.data.server)
            if (alias !== undefined) void checkAlias(alias).catch(() => undefined)
            return
          }
          for (const alias of allAliases) {
            if (stopped.signal.aborted) break
            void checkAlias(alias).catch(() => undefined)
          }
        })
      } catch {
        // Subscription errors never break plugin lifecycle.
      }
    })()
  }

  return {
    mechanism: registration.mechanism,
    accounts: registration.accounts,
    problems: [...problems, ...registration.problems],
    revoke,
    dispose: async () => {
      stopped.abort()
      await watchTask?.catch(() => undefined)
      await disposeApiKeySignIn()
    },
  }
}
