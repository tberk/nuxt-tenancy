import { isValidLabel, normalizeLabel, parseAuthority } from './host'
import { compileDirectory, isPlainObject, normalizeTenant, TenancyConfigError } from './directory'
import type { ModuleOptions, PrimaryHostRedirectStatus, ResolvedTenancyOptions, TenantResolverName, UnknownHostMode } from './types'

export { normalizeTenant, TenancyConfigError } from './directory'

const RESOLVERS: readonly TenantResolverName[] = ['customDomain', 'subdomain', 'header', 'lookup', 'path']
const DEFAULT_RESOLVERS: readonly TenantResolverName[] = ['customDomain', 'subdomain']
const DEFAULT_TENANT_HEADER = 'x-tenant-id'
const DEFAULT_APEX_SUBDOMAINS: readonly string[] = ['www']
const REDIRECT_STATUSES: readonly PrimaryHostRedirectStatus[] = [301, 302, 307, 308]
// An HTTP header name (RFC 9110 token).
const HEADER_NAME_RE = /^[!#$%&'*+\-.^\w`|~]+$/
// Headers the `header` resolver must not read: the host is resolved from them
// already, and a cookie is never a tenant id.
const RESERVED_HEADERS = new Set(['host', 'x-forwarded-host', 'forwarded', 'cookie', 'authorization'])
const UNKNOWN_HOST_MODES: readonly UnknownHostMode[] = ['404', 'continue']

/** Add a discovered lookup after both static address kinds. */
export function getDefaultResolvers({ lookup }: { lookup: boolean }): TenantResolverName[] {
  return lookup ? [...DEFAULT_RESOLVERS, 'lookup'] : [...DEFAULT_RESOLVERS]
}

/**
 * Validate and normalise module options once, at build time, so resolution
 * at request time can compare strings directly.
 */
export function resolveOptions(options: Partial<ModuleOptions> = {}, hasLookup = false): ResolvedTenancyOptions {
  if (!isPlainObject(options))
    throw new TenancyConfigError('Expected a tenancy configuration object.')
  if ('customDomains' in options)
    throw new TenancyConfigError('Remove "customDomains". Set "addresses" on each entry in "tenants", primary first.')
  if ('defaultAddress' in options)
    throw new TenancyConfigError('Remove "defaultAddress". The first entry in "addresses" is primary.')
  for (const name of ['rootDomains', 'tenants', 'resolvers', 'ignorePaths'] as const) {
    if (options[name] !== undefined && !Array.isArray(options[name]))
      throw new TenancyConfigError(`"${name}" must be a list.`)
  }
  const rootDomains = Array.from(options.rootDomains ?? [], domain => requireHost(domain, 'rootDomains'))

  const resolvers = unique(options.resolvers ?? getDefaultResolvers({ lookup: hasLookup }))
  for (const resolver of resolvers) {
    if (!RESOLVERS.includes(resolver))
      throw new TenancyConfigError(`Unknown resolver "${String(resolver)}" in "resolvers". Use one of: ${RESOLVERS.join(', ')}.`)
  }

  if (options.wildcardSubdomains !== undefined && typeof options.wildcardSubdomains !== 'boolean')
    throw new TenancyConfigError('"wildcardSubdomains" must be true or false.')
  if (options.wildcardSubdomains && hasLookup)
    throw new TenancyConfigError('"wildcardSubdomains" cannot be combined with a server/tenancy resolver.')
  if (options.wildcardSubdomains && (!rootDomains.length || options.tenants || resolvers.includes('lookup')))
    throw new TenancyConfigError('"wildcardSubdomains" requires a root domain and cannot be combined with "tenants" or a lookup resolver.')

  if (resolvers.includes('path') && !options.tenants)
    throw new TenancyConfigError('The "path" resolver requires "tenants". Database lookups now accept hosts only. Move dynamic tenants to hosts.')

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

  const tenantHeader = resolveTenantHeader(options.tenantHeader)

  const trustForwardedHost = options.trustForwardedHost === undefined ? false : options.trustForwardedHost
  if (typeof trustForwardedHost !== 'boolean')
    throw new TenancyConfigError(`"trustForwardedHost" must be true or false. Got "${String(trustForwardedHost)}".`)

  const trustForwardedProto = options.trustForwardedProto === undefined ? false : options.trustForwardedProto
  if (typeof trustForwardedProto !== 'boolean')
    throw new TenancyConfigError(`"trustForwardedProto" must be true or false. Got "${String(trustForwardedProto)}".`)

  if (trustForwardedProto && resolvers.includes('header') && tenantHeader === 'x-forwarded-proto')
    throw new TenancyConfigError('"tenantHeader" cannot be "x-forwarded-proto" with "trustForwardedProto" enabled.')

  const siteConfig = options.siteConfig === undefined ? true : options.siteConfig
  if (typeof siteConfig !== 'boolean')
    throw new TenancyConfigError(`"siteConfig" must be true or false. Got "${String(siteConfig)}".`)

  const apexSubdomains = resolveLabels(options.apexSubdomains === undefined ? DEFAULT_APEX_SUBDOMAINS : options.apexSubdomains, 'apexSubdomains')
  const reservedSubdomains = resolveLabels(options.reservedSubdomains === undefined ? [] : options.reservedSubdomains, 'reservedSubdomains')
  const both = apexSubdomains.filter(label => reservedSubdomains.includes(label))
  if (both.length)
    throw new TenancyConfigError(`"apexSubdomains" and "reservedSubdomains" both list: ${both.join(', ')}.`)

  const redirect = options.redirectToPrimaryHost ?? false
  if (typeof redirect !== 'boolean' && !REDIRECT_STATUSES.includes(redirect as PrimaryHostRedirectStatus))
    throw new TenancyConfigError(`"redirectToPrimaryHost" must be true, false or one of ${REDIRECT_STATUSES.join(', ')}. Got "${String(redirect)}".`)
  const redirectToPrimaryHost = redirect === true ? 302 : redirect

  const index = compileDirectory(rootDomains, apexSubdomains, reservedSubdomains, tenants)
  // Keep the original declaration positions for collision diagnostics above.
  rootDomains.sort((a, b) => b.length - a.length)
  return { rootDomains, resolvers, wildcardSubdomains, index, tenants, ignorePaths, unknownHost, tenantHeader, trustForwardedHost, trustForwardedProto, siteConfig, apexSubdomains, reservedSubdomains, redirectToPrimaryHost }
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

function resolveTenantHeader(value: unknown): string {
  if (value === undefined)
    return DEFAULT_TENANT_HEADER
  if (typeof value !== 'string' || !HEADER_NAME_RE.test(value.trim()))
    throw new TenancyConfigError(`"tenantHeader" must be a header name. Got "${String(value)}".`)
  const name = value.trim().toLowerCase()
  if (RESERVED_HEADERS.has(name))
    throw new TenancyConfigError(`"tenantHeader" cannot be "${name}".`)
  return name
}

/** Non-fatal problems with resolved options, worth a build-time warning. */
export function getOptionWarnings(options: Omit<ResolvedTenancyOptions, 'index'>): string[] {
  const warnings: string[] = []

  if (!options.tenants?.length && !options.wildcardSubdomains && !options.resolvers.includes('lookup') && !options.resolvers.includes('header'))
    warnings.push('No tenant source configured. Add "tenants", a server/tenancy resolver, or explicitly enable "wildcardSubdomains" with a root domain.')

  if (options.resolvers.includes('path')) {
    if (!options.rootDomains.length)
      warnings.push('The "path" resolver is enabled but "rootDomains" is empty.')
    const invalid = options.tenants?.map(tenant => tenant.id).filter(id => !isValidLabel(id))
    if (invalid?.length)
      warnings.push(`These tenant ids are not valid path segments: ${invalid.join(', ')}.`)
  }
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
