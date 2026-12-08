import { normalizeHost } from './host'
import type { PublicTenant, ResolvedTenancyOptions, Tenancy, Tenant, TenantResolverName } from './types'

// One lookup table per tenant list, so resolution stays O(1) however many
// tenants are configured. Tenants are frozen because every request shares them.
const tenantMaps = new WeakMap<Tenant[], Map<string, Readonly<Tenant>>>()

function getTenantMap(tenants: Tenant[]): Map<string, Readonly<Tenant>> {
  let map = tenantMaps.get(tenants)
  if (!map) {
    map = new Map(tenants.map(tenant => [tenant.id, deepFreeze(structuredClone(tenant))]))
    tenantMaps.set(tenants, map)
  }
  return map
}

/** What a request offers the resolvers besides its host. */
export interface ResolveInput {
  /** The value of the `tenantHeader` request header, read by the `header` resolver. */
  header?: string | null
}

/** A resolver that answers without waiting: every one but `lookup`. */
export type SyncTenantResolverName = Exclude<TenantResolverName, 'lookup'>

type Resolver = (host: string, options: ResolvedTenancyOptions, input: ResolveInput) => string | null

// A tenant id taken from a request header: letters, digits, `_`, `-` and `.`,
// starting with a letter or digit.
const HEADER_TENANT_RE = /^[a-z0-9][\w.-]{0,127}$/i

const resolvers: Record<SyncTenantResolverName, Resolver> = {
  customDomain: (host, options) => Object.hasOwn(options.customDomains, host) ? options.customDomains[host]! : null,

  subdomain: (host, options) => {
    // A root domain is the apex even when it sits below another root domain:
    // with `example.com` and `app.example.com`, `app.example.com` is no tenant.
    if (options.rootDomains.includes(host))
      return null
    const rootDomain = options.rootDomains.find(root => host.endsWith(`.${root}`))
    if (!rootDomain)
      return null
    const label = host.slice(0, -(rootDomain.length + 1))
    // Only a single label directly under a root domain is a tenant:
    // `acme.example.com` is, `eu.acme.example.com` is not.
    if (label.includes('.'))
      return null
    if (options.tenants && !getTenantMap(options.tenants).has(label))
      return null
    return label
  },

  header: (_host, options, input) => {
    const id = input.header?.trim()
    if (!id || !HEADER_TENANT_RE.test(id))
      return null
    if (options.tenants && !getTenantMap(options.tenants).has(id))
      return null
    return id
  },
}

/**
 * Run one of the synchronous resolvers on a normalised host. Returns the
 * tenant id, or `null` when it does not match.
 */
export function runResolver(name: SyncTenantResolverName, host: string, options: ResolvedTenancyOptions, input: ResolveInput = {}): string | null {
  return resolvers[name](host, options, input)
}

/** The resolution for a host that no resolver matched: the apex, or unknown. */
export function resolveUnmatched(host: string, options: ResolvedTenancyOptions): Tenancy {
  if (options.rootDomains.includes(host))
    return { state: 'apex', tenantId: null, host, rootDomain: host }
  return { state: 'unknown', tenantId: null, host, reason: 'no-match' }
}

/** Minimal headers interface: the web `Headers` class, or a plain lookup. */
export interface HeaderReader {
  get: (name: string) => string | null
}

/**
 * The raw host a request was made to: the `Host` header, or with
 * `trustForwardedHost` the `X-Forwarded-Host` header when present. When
 * `X-Forwarded-Host` lists several hosts, the last one is used: proxies append
 * to the list, so the last entry comes from the nearest proxy, while earlier
 * ones may come from the client.
 */
export function getRequestHost(headers: HeaderReader, options: Pick<ResolvedTenancyOptions, 'trustForwardedHost'>): string | null {
  if (options.trustForwardedHost) {
    const forwarded = headers.get('x-forwarded-host')?.split(',').map(value => value.trim()).filter(Boolean).at(-1)
    if (forwarded)
      return forwarded
  }
  return headers.get('host')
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
 * The headers a tenant can be resolved from with these options that cached
 * route rules do not vary by, given the headers the rules were built with.
 * Each such header lets one tenant's cached response reach another tenant.
 */
export function getUnvariedHeaders(options: Pick<ResolvedTenancyOptions, 'resolvers' | 'tenantHeader' | 'trustForwardedHost'>, variedHeaders: readonly string[]): string[] {
  return getResolutionHeaders(options).filter(header => !variedHeaders.includes(header))
}

/**
 * Resolve a raw `Host` value to one of three outcomes:
 *
 * - `tenant`: a resolver matched, in the order of `options.resolvers`.
 * - `apex`: the host is a root domain and no resolver matched it.
 * - `unknown`: the host is malformed, or neither of the above.
 *
 * Expects options from `resolveOptions()`. Pure and synchronous, so the
 * `lookup` resolver is skipped: the server middleware runs it.
 */
export function resolveTenant(rawHost: string | null | undefined, options: ResolvedTenancyOptions, input: ResolveInput = {}): Tenancy {
  const host = normalizeHost(rawHost)
  if (!host)
    return { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }

  for (const name of options.resolvers) {
    if (name === 'lookup')
      continue
    const tenantId = resolvers[name](host, options, input)
    if (tenantId !== null)
      return { state: 'tenant', tenantId, host, resolver: name }
  }

  return resolveUnmatched(host, options)
}

/**
 * The tenant with the given id: its entry in `options.tenants`, or a tenant
 * with no data when the id is not listed. The result is frozen and shared by
 * all requests.
 */
export function getTenantById(id: string, options: ResolvedTenancyOptions): Readonly<Tenant> {
  return (options.tenants && getTenantMap(options.tenants).get(id)) || deepFreeze({ id, public: {} } as Tenant)
}

/** The part of a tenant that is safe to send to the browser. */
export function toPublicTenant(tenant: Tenant): PublicTenant {
  return { id: tenant.id, public: structuredClone(tenant.public) }
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value))
      deepFreeze(child)
  }
  return value
}
