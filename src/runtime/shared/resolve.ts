import { deepFreeze, primaryHost } from './directory'
import { normalizeHost } from './host'
import type { PublicTenant, ResolvedTenancyOptions, Tenancy, Tenant, TenantAddress, TenantResolverName } from './types'

export { deepFreeze } from './directory'
export { getRequestHost } from './host'
export type { HeaderReader } from './host'

/** What a request offers the resolvers besides its host. */
export interface ResolveInput {
  /** The value of the `tenantHeader` request header, read by the `header` resolver. */
  header?: string | null
}

/** A resolver that answers without waiting: every one but `lookup`. */
export type SyncTenantResolverName = Exclude<TenantResolverName, 'lookup'>

// A tenant id taken from a request header: letters, digits, `_`, `-` and `.`,
// starting with a letter or digit.
export const HEADER_TENANT_RE = /^[a-z0-9][\w.-]{0,127}$/i

/** Where a host sits under the root domains. */
export interface HostMatch {
  /** Normalized hostname without scheme or port. */
  readonly host: string
  /** The root domain the host is, or is under. `null` for any other host. */
  readonly rootDomain: string | null
  /**
   * The single label directly under the root domain, such as `acme` for
   * `acme.example.com`. `null` for the root domain itself, for deeper hosts
   * such as `eu.acme.example.com` and for hosts outside the root domains.
   */
  readonly subdomain: string | null
}

/**
 * Match a normalised host against the root domains. A root domain is matched
 * before the domains it sits under: with `example.com` and `app.example.com`,
 * `app.example.com` is a root domain, not the subdomain `app`.
 */
export function matchHost(host: string, rootDomains: readonly string[]): HostMatch {
  if (rootDomains.includes(host))
    return { host, rootDomain: host, subdomain: null }
  let rootDomain: string | null = null
  for (const root of rootDomains) {
    if ((!rootDomain || root.length > rootDomain.length) && host.endsWith(`.${root}`))
      rootDomain = root
  }
  if (!rootDomain)
    return { host, rootDomain: null, subdomain: null }
  const label = host.slice(0, -(rootDomain.length + 1))
  return { host, rootDomain, subdomain: label.includes('.') ? null : label }
}

type DirectoryMatch = { match: HostMatch } & (
  | { state: 'tenant', source: 'static' | 'wildcard', tenant: Readonly<Tenant>, address: TenantAddress, isPrimary: boolean | null }
  | { state: 'apex' | 'reserved' | 'unknown' }
)

/** One decision for a canonical host. Only unknown hosts are candidates for lookup. */
export function matchDirectory(host: string, options: ResolvedTenancyOptions): DirectoryMatch {
  const match = matchHost(host, options.rootDomains)
  const { rootDomain, subdomain } = match
  const binding = options.index.byHost.get(host)
  if (binding) {
    const primary = primaryHost(binding.tenant.primary, options.rootDomains, rootDomain)
    return { match, state: 'tenant', source: 'static', ...binding, isPrimary: primary === null ? null : primary === host }
  }
  if (subdomain && options.reservedSubdomains.includes(subdomain))
    return { match, state: 'reserved' }
  if (host === rootDomain || (subdomain && options.apexSubdomains.includes(subdomain)))
    return { match, state: 'apex' }
  if (subdomain && options.wildcardSubdomains) {
    const address = { subdomain }
    return { match, state: 'tenant', source: 'wildcard', tenant: bareTenant(subdomain, address), address, isPrimary: true }
  }
  return { match, state: 'unknown' }
}

/**
 * Where a host sits under the root domains, as its resolution names
 * it: the root domain, and the single label under it. Empty for a host that
 * is not under a root domain, such as a custom domain.
 */
export function getHostPlace(match: Pick<HostMatch, 'rootDomain' | 'subdomain'>): { rootDomain?: string, subdomain?: string } {
  if (!match.rootDomain)
    return {}
  return match.subdomain ? { rootDomain: match.rootDomain, subdomain: match.subdomain } : { rootDomain: match.rootDomain }
}

/**
 * Run one of the synchronous resolvers on a normalised host. Returns the
 * tenant id, or `null` when it does not match.
 */
export function runResolver(name: SyncTenantResolverName, host: string, options: ResolvedTenancyOptions, input: ResolveInput = {}, directory = matchDirectory(host, options)): string | null {
  if (name === 'header') {
    const id = input.header?.trim()
    if (!id || !HEADER_TENANT_RE.test(id))
      return null
    return !options.tenants || options.index.byId.has(id) ? id : null
  }
  if (directory.state !== 'tenant')
    return null
  const kind = directory.address.domain !== undefined ? 'customDomain' : 'subdomain'
  return name === kind ? directory.tenant.id : null
}

/** Project the host classification onto the current request context. */
export function resolveUnmatched(host: string, directory: DirectoryMatch): Tenancy {
  const { match, state } = directory
  if (state === 'apex' || state === 'reserved') {
    return {
      state: 'apex', tenantId: null, host, rootDomain: match.rootDomain!,
      ...(match.subdomain && { subdomain: match.subdomain }),
      ...(state === 'reserved' && { reserved: true }),
    }
  }
  return { state: 'unknown', tenantId: null, host, reason: 'no-match', ...getHostPlace(match) }
}

/**
 * The request headers a tenant can be resolved from with these options, in
 * lowercase: always `host`, plus `x-forwarded-host` when it is trusted and the
 * tenant header when the `header` resolver is on.
 */
export function getResolutionHeaders(options: Pick<ResolvedTenancyOptions, 'resolvers' | 'tenantHeader' | 'trustForwardedHost'>): string[] {
  const headers = ['host']
  if (options.trustForwardedHost)
    headers.push('x-forwarded-host')
  if (options.resolvers.includes('header'))
    headers.push(options.tenantHeader)
  return headers
}

/**
 * The request headers that cached route rules vary by with these options: the
 * resolution headers and the trusted proxy scheme.
 */
export function getCacheHeaders(options: Pick<ResolvedTenancyOptions, 'resolvers' | 'tenantHeader' | 'trustForwardedHost' | 'trustForwardedProto'>): string[] {
  const headers = getResolutionHeaders(options)
  if (options.trustForwardedProto)
    headers.push('x-forwarded-proto')
  return headers
}

/**
 * The headers cached route rules must vary by with these options but do not,
 * given the headers the rules were built with.
 */
export function getUnvariedHeaders(options: Pick<ResolvedTenancyOptions, 'resolvers' | 'tenantHeader' | 'trustForwardedHost' | 'trustForwardedProto'>, variedHeaders: readonly string[]): string[] {
  return getCacheHeaders(options).filter(header => !variedHeaders.includes(header))
}

/**
 * Resolve a raw `Host` value to one of three outcomes:
 *
 * - `tenant`: a resolver matched, in the order of `options.resolvers`.
 * - `apex`: the host is a root domain and no resolver matched it.
 * - `unknown`: the host is malformed, or neither of the above.
 *
 * Only the server can run a lookup. When it would run, the host stays
 * unknown here because no later resolver can select its tenant.
 */
export function resolveTenant(rawHost: string | null | undefined, options: ResolvedTenancyOptions, input: ResolveInput = {}): Tenancy {
  const host = normalizeHost(rawHost)
  if (!host)
    return { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }

  const directory = matchDirectory(host, options)
  for (const name of options.resolvers) {
    if (name === 'lookup') {
      if (directory.state === 'unknown')
        break
      continue
    }
    const tenantId = runResolver(name, host, options, input, directory)
    if (tenantId !== null)
      return { state: 'tenant', tenantId, host, resolver: name, ...getHostPlace(directory.match) }
  }

  return resolveUnmatched(host, directory)
}

/** ID references only select configured snapshots. */
export function getTenantById(id: string, options: ResolvedTenancyOptions): Readonly<Tenant> | null {
  return options.index.byId.get(id) ?? null
}

export function getTenantList(options: ResolvedTenancyOptions): readonly Readonly<Tenant>[] | null {
  return options.index.list
}

/** A bare result from header or wildcard resolution. */
export function bareTenant(id: string, primary?: TenantAddress): Readonly<Tenant> {
  return deepFreeze({ id, public: {}, private: {}, ...(primary && { primary }) } as Tenant)
}

/** The part of a tenant that is safe to send to the browser. */
export function toPublicTenant(tenant: Tenant): PublicTenant {
  return { id: tenant.id, public: structuredClone(tenant.public) }
}
