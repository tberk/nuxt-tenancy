import { normalizeLabel, parseAuthority } from './host'
import { compileDirectory, isPlainObject, normalizeTenant, TenancyConfigError } from './directory'
import type { ModuleOptions, ResolvedTenancyOptions, UnknownHostMode } from './types'

export { normalizeTenant, TenancyConfigError } from './directory'

const DEFAULT_APEX_SUBDOMAINS: readonly string[] = ['www']
const UNKNOWN_HOST_MODES: readonly UnknownHostMode[] = ['404', 'continue']

export const removedOptions = {
  resolvers: 'Remove "resolvers". Configure tenant addresses in "tenants" and use server/tenancy.ts for unmatched hosts. Move path tenants to hosts.',
  tenantHeader: 'Remove "tenantHeader". Map requests to verified hosts at your gateway and overwrite X-Forwarded-Host before trusting it.',
  cache: 'Remove "cache". Route caches are always partitioned by tenant. "varyByHost" has no replacement.',
  redirectToPrimaryHost: 'Remove "redirectToPrimaryHost". Aliases serve requests directly. Choose eligible routes and verify redirect destinations in your application.',
}

/**
 * Validate and normalise module options once, at build time, so resolution
 * at request time can compare strings directly.
 */
export function resolveOptions(options: Partial<ModuleOptions> = {}, hasLookup = false): ResolvedTenancyOptions {
  if (!isPlainObject(options))
    throw new TenancyConfigError('Expected a tenancy configuration object.')
  for (const [key, message] of Object.entries(removedOptions)) {
    if (key in options)
      throw new TenancyConfigError(message)
  }
  if ('customDomains' in options)
    throw new TenancyConfigError('Remove "customDomains". Set "addresses" on each entry in "tenants", primary first.')
  if ('defaultAddress' in options)
    throw new TenancyConfigError('Remove "defaultAddress". The first entry in "addresses" is primary.')
  for (const name of ['rootDomains', 'tenants', 'ignorePaths'] as const) {
    if (options[name] !== undefined && !Array.isArray(options[name]))
      throw new TenancyConfigError(`"${name}" must be a list.`)
  }
  const rootDomains = Array.from(options.rootDomains ?? [], domain => requireHost(domain, 'rootDomains'))

  if (options.wildcardSubdomains !== undefined && typeof options.wildcardSubdomains !== 'boolean')
    throw new TenancyConfigError('"wildcardSubdomains" must be true or false.')
  if (options.wildcardSubdomains && hasLookup)
    throw new TenancyConfigError('"wildcardSubdomains" cannot be combined with a server/tenancy resolver.')
  if (options.wildcardSubdomains && (!rootDomains.length || options.tenants))
    throw new TenancyConfigError('"wildcardSubdomains" requires a root domain and cannot be combined with "tenants" or a lookup resolver.')

  const wildcardSubdomains = options.wildcardSubdomains ?? false
  const tenants = options.tenants
    ? Array.from(options.tenants, (entry: unknown) => {
        if (typeof entry === 'string' && !entry.trim())
          throw new TenancyConfigError('"tenants" contains an empty tenant id.')
        return normalizeTenant(typeof entry === 'string' ? { id: entry } : entry, 'config')
      })
    : null

  const ignorePaths = unique((options.ignorePaths ?? []).map((path) => {
    if (typeof path !== 'string' || !path.startsWith('/'))
      throw new TenancyConfigError(`"ignorePaths" entry "${String(path)}" must start with "/".`)
    if (/[?#]/.test(path))
      throw new TenancyConfigError(`"ignorePaths" entry "${path}" must not contain a query or fragment.`)
    return path
  }))

  const unknownHost = options.unknownHost === undefined ? '404' : options.unknownHost
  if (!UNKNOWN_HOST_MODES.includes(unknownHost))
    throw new TenancyConfigError(`"unknownHost" must be one of: ${UNKNOWN_HOST_MODES.join(', ')}. Got "${String(unknownHost)}".`)

  const trustForwardedHost = options.trustForwardedHost === undefined ? false : options.trustForwardedHost
  if (typeof trustForwardedHost !== 'boolean')
    throw new TenancyConfigError(`"trustForwardedHost" must be true or false. Got "${String(trustForwardedHost)}".`)

  const trustForwardedProto = options.trustForwardedProto === undefined ? false : options.trustForwardedProto
  if (typeof trustForwardedProto !== 'boolean')
    throw new TenancyConfigError(`"trustForwardedProto" must be true or false. Got "${String(trustForwardedProto)}".`)

  const siteConfig = options.siteConfig === undefined ? true : options.siteConfig
  if (typeof siteConfig !== 'boolean')
    throw new TenancyConfigError(`"siteConfig" must be true or false. Got "${String(siteConfig)}".`)

  const apexSubdomains = resolveLabels(options.apexSubdomains === undefined ? DEFAULT_APEX_SUBDOMAINS : options.apexSubdomains, 'apexSubdomains')
  const reservedSubdomains = resolveLabels(options.reservedSubdomains === undefined ? [] : options.reservedSubdomains, 'reservedSubdomains')
  const both = apexSubdomains.filter(label => reservedSubdomains.includes(label))
  if (both.length)
    throw new TenancyConfigError(`"apexSubdomains" and "reservedSubdomains" both list: ${both.join(', ')}.`)

  const index = compileDirectory(rootDomains, apexSubdomains, reservedSubdomains, tenants)
  // Keep the original declaration positions for collision diagnostics above.
  rootDomains.sort((a, b) => b.length - a.length)
  return { rootDomains, wildcardSubdomains, index, tenants, ignorePaths, unknownHost, trustForwardedHost, trustForwardedProto, siteConfig, apexSubdomains, reservedSubdomains }
}

function resolveLabels(value: unknown, option: string): string[] {
  if (!Array.isArray(value))
    throw new TenancyConfigError(`"${option}" must be a list of subdomains.`)
  const positions = new Map<string, number>()
  return Array.from(value, (label, i) => {
    const normalized = normalizeLabel(label)
    if (!normalized)
      throw new TenancyConfigError(`"${option}" entry "${String(label)}" is not a single subdomain label, such as "www".`)
    const previous = positions.get(normalized)
    if (previous !== undefined)
      throw new TenancyConfigError(`"${normalized}" is claimed by both ${option}[${previous}] and ${option}[${i}].`)
    positions.set(normalized, i)
    return normalized
  })
}

/** Non-fatal problems with resolved options, worth a build-time warning. */
export function getOptionWarnings(options: Omit<ResolvedTenancyOptions, 'index'>, hasLookup = false): string[] {
  const warnings: string[] = []

  if (!options.tenants?.length && !options.wildcardSubdomains && !hasLookup)
    warnings.push('No tenant source configured. Add "tenants", a server/tenancy resolver, or explicitly enable "wildcardSubdomains" with a root domain.')

  return warnings
}

function requireHost(value: unknown, option: string): string {
  const parsed = parseAuthority(value)
  if (!parsed)
    throw new TenancyConfigError(`"${option}" entry "${String(value)}" is not a valid host.`)
  if (parsed.port !== null)
    throw new TenancyConfigError(`"${option}" entry "${String(value)}" must not include a port.`)
  return parsed.host
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)]
}
