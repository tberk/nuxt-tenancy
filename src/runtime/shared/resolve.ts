import { normalizeHost } from './host'
import type { ResolvedTenancyOptions, TenancyResolver, TenantResolution } from './types'

type Resolver = (host: string, options: ResolvedTenancyOptions) => string | null

const resolvers: Record<TenancyResolver, Resolver> = {
  customDomain: (host, options) => options.customDomains[host] ?? null,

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
    if (options.tenants && !options.tenants.includes(label))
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
