import { normalizeHost } from './host'
import type { PublicTenant, ResolvedTenancyOptions, Tenant, TenancyResolver, TenantResolution } from './types'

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

type Resolver = (host: string, options: ResolvedTenancyOptions) => string | null

const resolvers: Record<TenancyResolver, Resolver> = {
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
}

/**
 * Resolve a raw `Host` value to one of three outcomes:
 *
 * - `tenant`: a resolver matched, in the order of `options.resolvers`.
 * - `apex`: the host is a root domain and no resolver matched it.
 * - `unknown`: the host is malformed, or neither of the above.
 *
 * Expects options from `resolveOptions()`. Pure and synchronous.
 */
export function resolveTenant(rawHost: string | null | undefined, options: ResolvedTenancyOptions): TenantResolution {
  const host = normalizeHost(rawHost)
  if (!host)
    return { state: 'unknown', tenant: null, host: null, reason: 'malformed-host' }

  for (const name of options.resolvers) {
    const tenant = resolvers[name](host, options)
    if (tenant !== null)
      return { state: 'tenant', tenant, host, resolver: name }
  }

  if (options.rootDomains.includes(host))
    return { state: 'apex', tenant: null, host, rootDomain: host }

  return { state: 'unknown', tenant: null, host, reason: 'no-match' }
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

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value))
      deepFreeze(child)
  }
  return value
}
