/**
 * The account wiring for the `mcp` mechanism: one OpenRouter MCP server per alias, through the contract's `accounts`
 * module, with host-managed OAuth or a host-configured static API key.
 *
 * OpenCode owns the credentials and keys per MCP server, named `openrouter` for `default` and `openrouter-<alias>` for
 * every other alias. OAuth sign-in is collected and stored by OpenCode's built-in MCP flow. A headless deployment can
 * supply the key through `accounts.<alias>.credential` or `accounts.<alias>.apiKeyEnv`; it is resolved here and handed
 * to the host's remote MCP config as a static Bearer header with `oauth: false`. The key never enters method input,
 * an answer, status, fixture or log. `accounts_list` reads only OpenCode's non-secret connection id and label.
 */
import type { Plugin } from "@opencode/plugin"
import { accountName, accountsOf, registerAccounts, type AccountProfile, type AccountsRegistration } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { resolveCredential } from "@we-the-rebel-alliance/plugin-contract/credentials"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { serverConfig, type OAuthOverrides } from "./provider/mcp.ts"

/** The context part registration needs: the two transforms, plus optional `mcp.list` and `integration.connection`. */
export type AccountsContext = Pick<Plugin.Context, "integration" | "mcp"> & {
  readonly integration: Pick<Plugin.Context["integration"], "transform"> & {
    readonly connection?: {
      readonly active: (integrationID: string) => Promise<{ readonly type: string; readonly id?: string; readonly label?: string } | undefined>
    }
  }
  readonly mcp: Pick<Plugin.Context["mcp"], "transform"> & Partial<Pick<Plugin.Context["mcp"], "list">>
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

/** Account registration result with the per-alias disposer. */
export interface OpenRouterAccountsRegistration extends AccountsRegistration {
  readonly dispose: () => Promise<void>
}

const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/
const OAUTH_KEYS = new Set([
  "redirectUri",
  "callbackPort",
  "authServerMetadataUrl",
  "redirect_uri",
  "callback_port",
  "auth_server_metadata_url",
])
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"])
const MAX_METADATA_URL_LENGTH = 2048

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

function readOAuthPair(raw: Record<string, unknown>, camel: string, snake: string, prefix: string): { readonly key: string; readonly value: unknown } | undefined {
  const hasCamel = raw[camel] !== undefined
  const hasSnake = raw[snake] !== undefined
  if (hasCamel && hasSnake) {
    throw invalidOption(prefix, `cannot set both ${camel} and ${snake}`, `Keep only ${camel} (or ${snake}).`)
  }
  if (hasCamel) return { key: camel, value: raw[camel] }
  if (hasSnake) return { key: snake, value: raw[snake] }
  return undefined
}

function parseOAuthOverrides(raw: unknown, prefix: string, checkConsistency: boolean): OAuthOverrides | undefined {
  if (raw === undefined) return undefined
  if (!plain(raw)) throw invalidOption(prefix, "is not an object", `Set ${prefix} to an object such as { "redirectUri": "https://..." }.`)
  for (const key of Object.keys(raw)) {
    if (!OAUTH_KEYS.has(key)) {
      throw invalidOption(
        `${prefix}.${key}`,
        "is not an oauth option",
        "Remove it. Supported keys are redirectUri, callbackPort, authServerMetadataUrl (or snake_case redirect_uri, callback_port, auth_server_metadata_url).",
      )
    }
  }
  const redirectEntry = readOAuthPair(raw, "redirectUri", "redirect_uri", prefix)
  let redirectUri: string | undefined
  if (redirectEntry !== undefined) {
    if (typeof redirectEntry.value !== "string") {
      throw invalidOption(`${prefix}.${redirectEntry.key}`, "must be a string", `Set ${redirectEntry.key} to a valid https: or loopback http: URL.`)
    }
    const trimmed = redirectEntry.value.trim()
    const problem = redirectProblem(trimmed)
    if (problem !== undefined) {
      throw invalidOption(`${prefix}.${redirectEntry.key}`, problem, "Use an https: redirect URL with callbackPort, or a loopback http: URL with a port.")
    }
    redirectUri = trimmed
  }
  const callbackEntry = readOAuthPair(raw, "callbackPort", "callback_port", prefix)
  let callbackPort: number | undefined
  if (callbackEntry !== undefined) {
    if (!isPort(callbackEntry.value)) {
      throw invalidOption(`${prefix}.${callbackEntry.key}`, "must be a whole number from 1 to 65535", `Set ${callbackEntry.key} to the local port that receives the forwarded callback.`)
    }
    callbackPort = callbackEntry.value
  }
  const metadataEntry = readOAuthPair(raw, "authServerMetadataUrl", "auth_server_metadata_url", prefix)
  let authServerMetadataUrl: string | undefined
  if (metadataEntry !== undefined) {
    if (typeof metadataEntry.value !== "string") {
      throw invalidOption(`${prefix}.${metadataEntry.key}`, "must be a string", `Set ${metadataEntry.key} to an https: OAuth metadata URL.`)
    }
    const trimmed = metadataEntry.value.trim()
    const problem = metadataUrlProblem(trimmed)
    if (problem !== undefined) {
      throw invalidOption(`${prefix}.${metadataEntry.key}`, problem, `Set ${metadataEntry.key} to a valid https: URL.`)
    }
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
    throw invalidOption(`${prefix}.callbackPort`, "must be set with an https: redirectUri", "Set callbackPort (or callback_port) to the local port your proxy forwards the redirect to.")
  }
  if (!hosted && callbackPort !== undefined) {
    throw invalidOption(`${prefix}.callbackPort`, "applies only to an https: redirectUri", "Remove callbackPort (or callback_port): a loopback redirect already names its port.")
  }
}

/** Validate top-level OpenRouter plugin options (`oauth`, etc.). */
export function readOpenRouterOptions(options: Readonly<Record<string, unknown>> = {}): { readonly oauth?: OAuthOverrides } {
  const oauth = parseOAuthOverrides(options.oauth, "options.oauth", true)
  return { ...(oauth === undefined ? {} : { oauth }) }
}

/** Resolve one alias's static API key from `credential` or `apiKeyEnv`, without ever returning it in an answer. */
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
    if (!resolved.ok) return { kind: "problem", message: resolved.problems[0] ?? `accounts.${profile.alias}.credential is invalid` }
    if (resolved.value !== undefined) return { kind: "key", secret: resolved.value.secret }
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
        message: `NEEDS_SIGN_IN: ${profile.alias} requires environment variable ${name}. Next step: set ${name} to an OpenRouter API key and restart OpenCode.`,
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

/** Register one vendor MCP server per alias with host-managed OAuth and return what was registered. */
export async function registerOpenRouterAccounts(
  context: AccountsContext,
  manifest: Manifest,
  options: Readonly<Record<string, unknown>>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<OpenRouterAccountsRegistration> {
  const parsed = readOpenRouterOptions(options)
  const plan = accountsOf(manifest, options)
  if (!plan.ok) {
    return {
      mechanism: manifest.accounts?.via,
      accounts: [],
      problems: plan.problems,
      dispose: async () => undefined,
    }
  }

  const configs = new Map<string, Readonly<Record<string, unknown>>>()
  const validProfiles: Record<string, Readonly<Record<string, unknown>>> = {}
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
    }
    if (profile.profile !== undefined) validProfiles[profile.alias] = profile.profile
  }

  if (configs.size === 0) {
    return {
      mechanism: plan.value.mechanism,
      accounts: [],
      problems,
      dispose: async () => undefined,
    }
  }

  const registrationOptions: Readonly<Record<string, unknown>> = options.accounts === undefined ? {} : { accounts: validProfiles }
  const registration = await registerAccounts(context, {
    manifest,
    options: registrationOptions,
    server: (account: AccountProfile) => configs.get(account.alias) ?? serverConfig(),
  })

  return {
    mechanism: registration.mechanism,
    accounts: registration.accounts,
    problems: [...problems, ...registration.problems],
    dispose: async () => undefined,
  }
}
