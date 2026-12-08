import { isValidLabel, normalizeHost } from './host'
import type { ModuleOptions, ResolvedTenancyOptions, TenancyResolver, UnknownTenantMode } from './types'

const RESOLVERS: readonly TenancyResolver[] = ['customDomain', 'subdomain']
const UNKNOWN_TENANT_MODES: readonly UnknownTenantMode[] = ['404', 'continue']

/** Thrown for invalid `tenancy` options, so the build stops with a clear message. */
export class TenancyConfigError extends Error {
  constructor(message: string) {
    super(`[nuxt-tenancy] ${message}`)
    this.name = 'TenancyConfigError'
  }
}

/**
 * Validate and normalise module options once, at build time, so resolution
 * at request time can compare strings directly.
 */
export function resolveOptions(options: Partial<ModuleOptions> = {}): ResolvedTenancyOptions {
  const rootDomains = unique((options.rootDomains ?? []).map(domain => requireHost(domain, 'rootDomains')))
  // Longest first, so a nested root domain such as `app.example.com` is matched
  // before `example.com`.
  rootDomains.sort((a, b) => b.length - a.length)

  const resolvers = unique(options.resolvers ?? [...RESOLVERS])
  for (const resolver of resolvers) {
    if (!RESOLVERS.includes(resolver))
      throw new TenancyConfigError(`Unknown resolver "${String(resolver)}" in "resolvers". Use one of: ${RESOLVERS.join(', ')}.`)
  }

  const customDomains: Record<string, string> = {}
  for (const [domain, tenant] of Object.entries(options.customDomains ?? {})) {
    const host = requireHost(domain, 'customDomains')
    if (typeof tenant !== 'string' || !tenant.trim())
      throw new TenancyConfigError(`"customDomains" maps "${domain}" to an empty tenant id.`)
    if (host in customDomains && customDomains[host] !== tenant)
      throw new TenancyConfigError(`"customDomains" maps "${host}" to both "${customDomains[host]}" and "${tenant}".`)
    customDomains[host] = tenant
  }

  let tenants: string[] | null = null
  if (options.tenants) {
    tenants = unique(options.tenants.map((tenant) => {
      if (typeof tenant !== 'string' || !tenant.trim())
        throw new TenancyConfigError('"tenants" contains an empty tenant id.')
      return tenant
    }))
  }

  const ignorePaths = unique((options.ignorePaths ?? []).map((path) => {
    if (typeof path !== 'string' || !path.startsWith('/'))
      throw new TenancyConfigError(`"ignorePaths" entry "${String(path)}" must start with "/".`)
    if (/[?#]/.test(path))
      throw new TenancyConfigError(`"ignorePaths" entry "${path}" must not contain a query or fragment.`)
    return path
  }))

  const unknownTenant = options.unknownTenant ?? '404'
  if (!UNKNOWN_TENANT_MODES.includes(unknownTenant))
    throw new TenancyConfigError(`"unknownTenant" must be one of: ${UNKNOWN_TENANT_MODES.join(', ')}. Got "${String(unknownTenant)}".`)

  return { rootDomains, resolvers, customDomains, tenants, ignorePaths, unknownTenant }
}

/** Non-fatal problems with resolved options, worth a build-time warning. */
export function getOptionWarnings(options: ResolvedTenancyOptions): string[] {
  const warnings: string[] = []

  if (options.resolvers.includes('subdomain') && !options.rootDomains.length)
    warnings.push('The "subdomain" resolver is enabled but "rootDomains" is empty, so it never matches.')

  if (options.tenants && options.resolvers.includes('subdomain')) {
    const invalid = options.tenants.filter(tenant => !isValidLabel(tenant))
    if (invalid.length)
      warnings.push(`These tenant ids are not valid subdomains, so the "subdomain" resolver never matches them: ${invalid.join(', ')}.`)
  }

  if (!options.resolvers.length && !options.rootDomains.length)
    warnings.push('No resolvers and no "rootDomains" are configured, so every request is an unknown host.')

  return warnings
}

function requireHost(value: unknown, option: string): string {
  const host = typeof value === 'string' ? normalizeHost(value) : null
  if (!host)
    throw new TenancyConfigError(`"${option}" entry "${String(value)}" is not a valid host.`)
  // normalizeHost only trims, lowercases and strips a trailing dot or port, so
  // any other difference here is a port.
  if ((value as string).trim().toLowerCase().replace(/\.$/, '') !== host)
    throw new TenancyConfigError(`"${option}" entry "${String(value)}" must not include a port.`)
  return host
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)]
}
