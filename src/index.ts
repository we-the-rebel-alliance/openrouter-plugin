/**
 * The plugin's one entry: `Plugin.define({ id, setup })`, the host gate, the accounts, and one `register` call.
 *
 * `register` wires doors 1 to 3 from `handlers`, resolves accounts and generates the access rules. OpenRouter's own MCP
 * tools are declared in the manifest as `mcp:` rows and are not registered here: the vendor's server owns them. The
 * shared MCP guard asks every time on direct raw writes while allowing a commit's fresh inner call without a second question.
 */
import { Plugin } from "@opencode/plugin"
import { accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { assertHost, createMcpActionAllowance, register } from "@we-the-rebel-alliance/plugin-contract/register"
import { accountDetailsFor, readOpenRouterOptions, registerOpenRouterAccounts } from "./accounts.ts"
import { handlersFor } from "./handlers/index.ts"
import { manifest, version } from "./manifest.ts"
import { createMcpProvider } from "./provider/mcp.ts"
import { createProvider } from "./provider/tools.ts"
import { MCP_ROUTES } from "./mcp-routes.ts"
import { readSkills, registerSkills } from "./skills.ts"

export default Plugin.define({
  id: manifest.plugin.name,
  async setup(context) {
    assertHost(context, manifest)
    const options = context.options ?? {}
    readOpenRouterOptions(options)

    // The alias is the account: an unreadable accounts option is refused before anything is registered.
    const accounts = accountsOf(manifest, options)
    if (!accounts.ok) throw new Error(`OPTIONS_INVALID: ${accounts.problems.join("; ")}. Next step: fix the plugin's accounts option.`)

    // One OpenRouter MCP server per alias, named openrouter or openrouter-<alias>, with OpenCode-managed OAuth.
    const accountRegistration = await registerOpenRouterAccounts(context, manifest, options)
    const aliases = accounts.value.accounts.map((account) => account.alias)
    const mcpAllowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases, manifest, routes: MCP_ROUTES })

    const handlers = handlersFor({
      manifest,
      version,
      hostVersion: context.app.version,
      accounts: accounts.value.accounts,
      accountProblems: accountRegistration.problems,
      provider: createMcpProvider(context.mcp),
      tools: createProvider(context.tool, context.mcp, mcpAllowance),
      accountDetails: (alias) => accountDetailsFor(context, alias),
    })
    const registration = await register(context, manifest, handlers, { telemetry: { version }, mcpGuard: mcpAllowance })

    try {
      // The contract's register does not touch skills; this plugin registers its own four, and disposes them first.
      const skills = readSkills()
      const skillsRegistration = await registerSkills(context, skills)
      return async () => {
        await skillsRegistration.dispose()
        await registration.dispose()
        await accountRegistration.dispose?.()
      }
    } catch (error) {
      await registration.dispose()
      await accountRegistration.dispose?.()
      throw error
    }
  },
})
