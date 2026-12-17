import { isValidLabel, normalizeHost } from './host'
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
  /** The first path segment, from `getPathSegment()`, read by the `path` resolver. */
  path?: string | null
}

/**
 * The request header that carries the path segment of a tenant found by the
 * `path` resolver to Nitro's route cache, which keys by path and by the headers in
 * `varies`: the app sees the path without the tenant's prefix, so the path
 * alone would give all tenants one entry. The server sets or removes it on
 * every request, so a value sent by a client is never read.
 */
export const PATH_TENANT_HEADER = 'x-nuxt-tenancy-path'

// A `.` or `..` segment, also percent-encoded, anywhere in a path.
const DOT_SEGMENT_RE = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i

/**
 * The first segment of a pathname when it could name a tenant, such as `acme`
 * for `/acme/pricing`: a lowercase label of letters, digits and hyphens, like
 * a subdomain. `null` for any other path, such as `/_nuxt/entry.js`, and for a
 * path with `.` or `..` segments, which would point outside the prefix.
 */
export function getPathSegment(pathname: string): string | null {
  if (!pathname.startsWith('/') || DOT_SEGMENT_RE.test(pathname))
    return null
  const end = pathname.indexOf('/', 1)
  const segment = end === -1 ? pathname.slice(1) : pathname.slice(1, end)
  return segment && isValidLabel(segment) ? segment : null
}

/** A pathname without the tenant's path prefix: `/pricing` for `/acme/pricing`. */
export function stripPathPrefix(pathname: string, prefix: string): string {
  return pathname.slice(prefix.length) || '/'
}

/** Join an app base such as `/` or `/app/` and a path below it, without a trailing slash. */
export function joinPath(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`.replace(/\/+$/, '') || '/'
}

/**
 * The app config of a request of a tenant in the path: the tenant's prefix is
 * the app's base URL, so the router, links, `navigateTo()` and anything else
 * that reads the base URL stay with the tenant, on the server as in the
 * browser. Build assets and public files keep the app's own base URL.
 */
export function withPathBase<T extends { baseURL?: string, cdnURL?: string }>(app: T, prefix: string): T & { baseURL: string, cdnURL: string } {
  const base = app.baseURL || '/'
  return { ...app, baseURL: `${joinPath(base, prefix)}/`, cdnURL: app.cdnURL || base }
}

/**
 * A redirect target with the tenant's path prefix: the app redirects to its
 * own paths, such as `/login`, which the tenant is served `/acme/login`. A
 * target that has the prefix already, as `navigateTo()` writes it, one on
 * another origin, and a relative one, are returned as they are.
 */
export function prefixLocation(location: string, prefix: string, base = '/'): string {
  if (!location.startsWith('/') || location.startsWith('//') || location.startsWith('/\\'))
    return location
  const root = base.replace(/\/+$/, '')
  if (root && location !== root && !location.startsWith(`${root}/`) && !location.startsWith(`${root}?`))
    return location
  const rest = location.slice(root.length)
  if (rest === prefix || [`${prefix}/`, `${prefix}?`, `${prefix}#`].some(start => rest.startsWith(start)))
    return location
  return `${root}${prefix}${rest}`
}

/** A resolver that answers without waiting: every one but `lookup`. */
export type SyncTenantResolverName = Exclude<TenantResolverName, 'lookup'>

type Resolver = (host: string, options: ResolvedTenancyOptions, input: ResolveInput) => string | null

// A tenant id taken from a request header: letters, digits, `_`, `-` and `.`,
// starting with a letter or digit.
export const HEADER_TENANT_RE = /^[a-z0-9][\w.-]{0,127}$/i

/** Where a host sits under the root domains. */
export interface HostMatch {
  /** The root domain the host is, or is under. `null` for any other host. */
  rootDomain: string | null
  /**
   * The first path segment, such as `acme` for `example.com/acme/pricing`,
   * when the `path` resolver asks whether it names a tenant on this host.
   * `null` when the resolver is asked about the host.
   */
  path: string | null
  /**
   * The single label directly under the root domain, such as `acme` for
   * `acme.example.com`. `null` for the root domain itself, for deeper hosts
   * such as `eu.acme.example.com` and for hosts outside the root domains.
   */
  subdomain: string | null
}

/**
 * Match a normalised host against the root domains. A root domain is matched
 * before the domains it sits under: with `example.com` and `app.example.com`,
 * `app.example.com` is a root domain, not the subdomain `app`.
 */
export function matchHost(host: string, rootDomains: readonly string[]): HostMatch {
  if (rootDomains.includes(host))
    return { rootDomain: host, subdomain: null, path: null }
  // Root domains are sorted longest first by resolveOptions().
  const rootDomain = rootDomains.find(root => host.endsWith(`.${root}`)) ?? null
  if (!rootDomain)
    return { rootDomain: null, subdomain: null, path: null }
  const label = host.slice(0, -(rootDomain.length + 1))
  return { rootDomain, subdomain: label.includes('.') ? null : label, path: null }
}

const resolvers: Record<SyncTenantResolverName, Resolver> = {
  customDomain: (host, options) => Object.hasOwn(options.customDomains, host) ? options.customDomains[host]! : null,

  subdomain: (host, options) => {
    // Only a single label directly under a root domain is a tenant:
    // `acme.example.com` is, `eu.acme.example.com` is not.
    const { subdomain } = matchHost(host, options.rootDomains)
    if (!subdomain || isApexLabel(subdomain, options))
      return null
    if (options.tenants && !getTenantMap(options.tenants).has(subdomain))
      return null
    return subdomain
  },

  header: (_host, options, input) => {
    const id = input.header?.trim()
    if (!id || !HEADER_TENANT_RE.test(id))
      return null
    if (options.tenants && !getTenantMap(options.tenants).has(id))
      return null
    return id
  },

  path: (host, options, input) => {
    // Only on a root domain, so every other host is still checked. Without a
    // `tenants` list any segment would be a tenant, so the server asks the
    // lookup resolver instead.
    if (!input.path || !options.tenants || !getPathRoot(host, options))
      return null
    return getTenantMap(options.tenants).has(input.path) ? input.path : null
  },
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
export function runResolver(name: SyncTenantResolverName, host: string, options: ResolvedTenancyOptions, input: ResolveInput = {}): string | null {
  return resolvers[name](host, options, input)
}

/** The resolution for a host that no resolver matched: the apex, or unknown. */
export function resolveUnmatched(host: string, options: ResolvedTenancyOptions, match = matchHost(host, options.rootDomains)): Tenancy {
  const { rootDomain, subdomain } = match
  if (rootDomain === host)
    return { state: 'apex', tenantId: null, host, rootDomain }
  if (rootDomain && subdomain && isApexLabel(subdomain, options)) {
    // The two lists never share a label, which the options check.
    const reserved = options.reservedSubdomains.includes(subdomain)
    return { state: 'apex', tenantId: null, host, rootDomain, subdomain, ...(reserved ? { reserved } : {}) }
  }
  return { state: 'unknown', tenantId: null, host, reason: 'no-match', ...getHostPlace(match) }
}

/** Whether a label under a root domain is in `apexSubdomains` or `reservedSubdomains`. */
export function isApexLabel(label: string, options: Pick<ResolvedTenancyOptions, 'apexSubdomains' | 'reservedSubdomains'>): boolean {
  return options.apexSubdomains.includes(label) || options.reservedSubdomains.includes(label)
}

/**
 * The root domain a host serves as the apex of, where the `path` resolver
 * looks for tenants: the root domain itself, or a subdomain of it in
 * `apexSubdomains` such as `www.example.com`. `null` for any other host.
 */
export function getPathRoot(host: string, options: Pick<ResolvedTenancyOptions, 'rootDomains' | 'apexSubdomains'>): string | null {
  if (options.rootDomains.includes(host))
    return host
  const { rootDomain, subdomain } = matchHost(host, options.rootDomains)
  return rootDomain && subdomain && options.apexSubdomains.includes(subdomain) ? rootDomain : null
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
 * The request headers that cached route rules vary by with these options: the
 * resolution headers, the trusted proxy scheme and, with the `path` resolver,
 * the header that the server sets to the tenant it found in the path.
 */
export function getCacheHeaders(options: Pick<ResolvedTenancyOptions, 'resolvers' | 'tenantHeader' | 'trustForwardedHost' | 'trustForwardedProto'>): string[] {
  const headers = getResolutionHeaders(options)
  if (options.trustForwardedProto)
    headers.push('x-forwarded-proto')
  if (options.resolvers.includes('path'))
    headers.push(PATH_TENANT_HEADER)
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
    if (tenantId !== null) {
      const place = getHostPlace(matchHost(host, options.rootDomains))
      return name === 'path' ? { state: 'tenant', tenantId, host, resolver: name, ...place, pathPrefix: `/${input.path}` } : { state: 'tenant', tenantId, host, resolver: name, ...place }
    }
  }

  return resolveUnmatched(host, options)
}

/**
 * The tenant with the given id: its entry in `options.tenants`, or a tenant
 * with no data when the id is not listed. The result is frozen and shared by
 * all requests.
 */
export function getTenantById(id: string, options: ResolvedTenancyOptions): Readonly<Tenant> {
  return (options.tenants && getTenantMap(options.tenants).get(id)) || deepFreeze({ id, public: {}, private: {} } as Tenant)
}

/**
 * The tenants of `options.tenants`, in the order they are listed, or `null`
 * without a list. The tenants are those that requests resolve to, frozen and
 * shared, in a frozen array of its own.
 */
export function getTenantList(options: Pick<ResolvedTenancyOptions, 'tenants'>): readonly Readonly<Tenant>[] | null {
  return options.tenants ? Object.freeze([...getTenantMap(options.tenants).values()]) : null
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
