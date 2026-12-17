import { isValidLabel, normalizeHost } from './host'
import type { ModuleOptions, PrimaryHostRedirectStatus, ResolvedTenancyOptions, Tenant, TenantDefinition, TenantResolverName, UnknownHostMode } from './types'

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

/**
 * The resolvers to use when the `resolvers` option is not set. With a lookup
 * resolver, it runs after the built-in ones, and `subdomain` is left out
 * unless there is a `tenants` list: without one, `subdomain` takes every
 * subdomain as a tenant before the lookup resolver could check it.
 */
export function getDefaultResolvers({ lookup, tenants }: { lookup: boolean, tenants?: unknown }): TenantResolverName[] {
  if (!lookup)
    return [...DEFAULT_RESOLVERS]
  return tenants ? [...DEFAULT_RESOLVERS, 'lookup'] : ['customDomain', 'lookup']
}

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

  const resolvers = unique(options.resolvers ?? [...DEFAULT_RESOLVERS])
  for (const resolver of resolvers) {
    if (!RESOLVERS.includes(resolver))
      throw new TenancyConfigError(`Unknown resolver "${String(resolver)}" in "resolvers". Use one of: ${RESOLVERS.join(', ')}.`)
  }

  const customDomains: Record<string, string> = {}
  for (const [domain, tenant] of Object.entries(options.customDomains ?? {})) {
    const host = requireHost(domain, 'customDomains')
    if (typeof tenant !== 'string' || !tenant.trim())
      throw new TenancyConfigError(`"customDomains" maps "${domain}" to an empty tenant id.`)
    if (Object.hasOwn(customDomains, host) && customDomains[host] !== tenant)
      throw new TenancyConfigError(`"customDomains" maps "${host}" to both "${customDomains[host]}" and "${tenant}".`)
    customDomains[host] = tenant
  }

  if (options.wildcardSubdomains !== undefined && typeof options.wildcardSubdomains !== 'boolean')
    throw new TenancyConfigError('"wildcardSubdomains" must be true or false.')
  if (options.wildcardSubdomains && (!rootDomains.length || options.tenants || resolvers.includes('lookup')))
    throw new TenancyConfigError('"wildcardSubdomains" requires a root domain and cannot be combined with "tenants" or a lookup resolver.')

  const tenants = options.tenants ? resolveTenants(options.tenants) : null

  const ignorePaths = unique((options.ignorePaths ?? []).map((path) => {
    if (typeof path !== 'string' || !path.startsWith('/'))
      throw new TenancyConfigError(`"ignorePaths" entry "${String(path)}" must start with "/".`)
    if (/[?#]/.test(path))
      throw new TenancyConfigError(`"ignorePaths" entry "${path}" must not contain a query or fragment.`)
    return path
  }))

  const unknownHost = options.unknownHost ?? '404'
  if (!UNKNOWN_HOST_MODES.includes(unknownHost))
    throw new TenancyConfigError(`"unknownHost" must be one of: ${UNKNOWN_HOST_MODES.join(', ')}. Got "${String(unknownHost)}".`)

  const tenantHeader = resolveTenantHeader(options.tenantHeader)

  const trustForwardedHost = options.trustForwardedHost ?? false
  if (typeof trustForwardedHost !== 'boolean')
    throw new TenancyConfigError(`"trustForwardedHost" must be true or false. Got "${String(trustForwardedHost)}".`)

  const trustForwardedProto = options.trustForwardedProto ?? false
  if (typeof trustForwardedProto !== 'boolean')
    throw new TenancyConfigError(`"trustForwardedProto" must be true or false. Got "${String(trustForwardedProto)}".`)

  if (trustForwardedProto && resolvers.includes('header') && tenantHeader === 'x-forwarded-proto')
    throw new TenancyConfigError('"tenantHeader" cannot be "x-forwarded-proto" with "trustForwardedProto" enabled.')

  const siteConfig = options.siteConfig ?? true
  if (typeof siteConfig !== 'boolean')
    throw new TenancyConfigError(`"siteConfig" must be true or false. Got "${String(siteConfig)}".`)

  const apexSubdomains = resolveLabels(options.apexSubdomains ?? DEFAULT_APEX_SUBDOMAINS, 'apexSubdomains')
  const reservedSubdomains = resolveLabels(options.reservedSubdomains ?? [], 'reservedSubdomains')
  const both = apexSubdomains.filter(label => reservedSubdomains.includes(label))
  if (both.length)
    throw new TenancyConfigError(`"apexSubdomains" and "reservedSubdomains" both list: ${both.join(', ')}.`)

  const redirect = options.redirectToPrimaryHost ?? false
  if (typeof redirect !== 'boolean' && !REDIRECT_STATUSES.includes(redirect as PrimaryHostRedirectStatus))
    throw new TenancyConfigError(`"redirectToPrimaryHost" must be true, false or one of ${REDIRECT_STATUSES.join(', ')}. Got "${String(redirect)}".`)
  const redirectToPrimaryHost = redirect === true ? 302 : redirect

  return { rootDomains, resolvers, customDomains, tenants, ignorePaths, unknownHost, tenantHeader, trustForwardedHost, trustForwardedProto, siteConfig, apexSubdomains, reservedSubdomains, redirectToPrimaryHost }
}

function resolveLabels(value: unknown, option: string): string[] {
  if (!Array.isArray(value))
    throw new TenancyConfigError(`"${option}" must be a list of subdomains.`)
  return unique(value.map((label) => {
    const normalized = typeof label === 'string' ? label.trim().toLowerCase() : ''
    if (!isValidLabel(normalized))
      throw new TenancyConfigError(`"${option}" entry "${String(label)}" is not a single subdomain label, such as "www".`)
    return normalized
  }))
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
export function getOptionWarnings(options: ResolvedTenancyOptions): string[] {
  const warnings: string[] = []

  if (options.resolvers.includes('subdomain') && !options.rootDomains.length)
    warnings.push('The "subdomain" resolver is enabled but "rootDomains" is empty, so it never matches.')

  if (options.resolvers.includes('path') && !options.rootDomains.length)
    warnings.push('The "path" resolver is enabled but "rootDomains" is empty, so it never matches. It takes tenants from paths on a root domain.')

  if (options.tenants) {
    const invalid = options.tenants.map(tenant => tenant.id).filter(id => !isValidLabel(id))
    if (invalid.length && options.resolvers.includes('subdomain'))
      warnings.push(`These tenant ids are not valid subdomains, so the "subdomain" resolver never matches them: ${invalid.join(', ')}.`)
    if (invalid.length && options.resolvers.includes('path'))
      warnings.push(`These tenant ids are not valid path segments (lowercase letters, digits and hyphens), so the "path" resolver never matches them: ${invalid.join(', ')}.`)
  }

  if (options.tenants && options.resolvers.includes('subdomain')) {
    const labels = [...options.apexSubdomains, ...options.reservedSubdomains]
    const hidden = options.tenants.map(tenant => tenant.id).filter(id => labels.includes(id))
    if (hidden.length)
      warnings.push(`These tenant ids are in "apexSubdomains" or "reservedSubdomains", so the "subdomain" resolver never matches them: ${hidden.join(', ')}.`)
  }

  if (options.tenants && options.resolvers.includes('customDomain')) {
    const known = new Set(options.tenants.map(tenant => tenant.id))
    const missing = unique(Object.values(options.customDomains).filter(id => !known.has(id)))
    if (missing.length)
      warnings.push(`"customDomains" maps to tenant ids that are not in "tenants", so they have no tenant data: ${missing.join(', ')}.`)
  }

  if (!options.resolvers.length && !options.rootDomains.length)
    warnings.push('No resolvers and no "rootDomains" are configured, so every request is an unknown host.')

  return warnings
}

function resolveTenants(definitions: readonly TenantDefinition[]): Tenant[] {
  if (!Array.isArray(definitions))
    throw new TenancyConfigError('"tenants" must be a list of tenant ids or tenant objects.')

  const tenants = new Map<string, Tenant>()
  // Ids listed as plain strings may repeat; a tenant with data may not.
  const withData = new Set<string>()
  for (const definition of definitions as unknown[]) {
    const shorthand = typeof definition === 'string'
    if (shorthand && !definition.trim())
      throw new TenancyConfigError('"tenants" contains an empty tenant id.')
    const tenant = normalizeTenant(shorthand ? { id: definition } : definition, 'config')
    const { id } = tenant
    if (tenants.has(id) && (!shorthand || withData.has(id)))
      throw new TenancyConfigError(`"tenants" lists "${id}" more than once.`)

    if (!shorthand)
      withData.add(id)
    tenants.set(id, tenant)
  }
  return [...tenants.values()]
}

/** Validate the module-owned shape. Application fields are erased by TypeScript. */
export function normalizeTenant(value: unknown, source: 'config' | 'lookup' | 'job'): Tenant {
  const caller = source === 'lookup' ? 'The tenant resolver returned' : 'runWithTenant() got'
  if (!isPlainObject(value) || typeof value.id !== 'string' || !value.id.trim()) {
    const hint = 'Supply a plain object with a nonempty "id".'
    if (source === 'config')
      throw new TenancyConfigError(`"tenants" contains an invalid entry. ${hint}`)
    throw new TypeError(`[nuxt-tenancy] ${caller} an invalid tenant. ${hint}`)
  }

  const { id, addresses, primary } = value
  function invalid(problem: string): never {
    if (source === 'config')
      throw new TenancyConfigError(`"tenants" entry "${id}" has ${problem}`)
    throw new TypeError(`[nuxt-tenancy] ${caller} tenant "${id}" with ${problem}`)
  }

  // Jobs can receive a record from either source. An undefined optional field is absent.
  if (source === 'config' && primary !== undefined)
    invalid('a "primary" field. Set "addresses" on configured tenants instead.')
  if (source === 'lookup' && addresses !== undefined)
    invalid('an "addresses" field. A lookup can supply a single "primary" address.')
  if (addresses !== undefined && primary !== undefined)
    invalid('both "addresses" and "primary". Supply only one of them.')
  for (const key of Object.keys(value)) {
    if (key === 'id' || key === 'public' || key === 'private' || key === 'site' || key === 'addresses' || key === 'primary')
      continue
    invalid(`an unexpected field "${key}". Move application data under "private" or "public".`)
  }
  for (const key of ['public', 'private', 'site']) {
    if (value[key] !== undefined && !isPlainObject(value[key]))
      invalid(`a "${key}" field that is not a plain object.`)
  }
  return {
    id,
    public: value.public ?? {},
    private: value.private ?? {},
    ...(value.site !== undefined && { site: value.site }),
    ...(addresses !== undefined && { addresses }),
    ...(primary !== undefined && { primary }),
  } as Tenant
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null)
    return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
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
