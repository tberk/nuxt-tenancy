import { isValidLabel, normalizeHost } from '../shared/host'
import type { BareTenantId, PublicFields, PublicTenant, Tenancy, TenancyState, TenantAddress, TenantPublicData, TenantSource } from '../shared/types'

/** A tenant for `mockTenant`: its id, or its id and public data. */
export type MockTenantInput = BareTenantId<PublicFields> | ({ id: string } & PublicFields)

/**
 * Fields of the resolution that `mockTenant` sets, as `useTenancy()` returns
 * it. Each one left out takes its default.
 */
export interface MockTenancyOptions {
  /**
   * `tenant` with a tenant and `apex` without one, by default. Pass `unknown`
   * without a tenant for an unknown host in `continue` mode.
   */
  state?: Tenancy['state']
  /** The normalised host. `null` only for an unknown host. */
  host?: string | null
  source?: TenantSource
  address?: TenantAddress
  isPrimary?: boolean | null
  overridden?: { host: string }
  /** The root domain the host is, or is below. */
  rootDomain?: string
  /** The single label under the root domain. */
  subdomain?: string
  /** Why an unknown host has no tenant. @default 'no-match' */
  reason?: 'malformed-host' | 'no-match'
}

/** The fields each state takes, besides `state`. */
const FIELDS: Record<Tenancy['state'], readonly (keyof MockTenancyOptions)[]> = {
  tenant: ['host', 'source', 'address', 'isPrimary', 'rootDomain', 'subdomain'],
  apex: ['host', 'rootDomain', 'subdomain'],
  reserved: ['host', 'rootDomain', 'subdomain'],
  unknown: ['host', 'reason', 'rootDomain', 'subdomain'],
}

/** The tenancy state that `mockTenant` sets. */
export function createMockState(tenant: MockTenantInput | null, options: MockTenancyOptions = {}): TenancyState {
  if (('resolver' in options && options.resolver === 'path') || 'pathPrefix' in options)
    throw new TypeError('[nuxt-tenancy] Path tenancy was removed. Remove resolver "path" and "pathPrefix" from mockTenant(). Use a tenant host instead.')
  if ('resolver' in options)
    throw new TypeError('[nuxt-tenancy] Replace "resolver" with "source" and "address" in mockTenant().')
  if ('reserved' in options)
    throw new TypeError('[nuxt-tenancy] Replace "reserved" with state: "reserved" in mockTenant().')
  if (tenant !== null && (typeof tenant === 'string' ? !tenant : !tenant?.id))
    throw new TypeError('[nuxt-tenancy] mockTenant() takes a tenant id, a tenant with an `id`, or `null`.')
  const publicTenant: PublicTenant | null = tenant === null
    ? null
    : typeof tenant === 'string'
      ? { id: tenant, public: {} as TenantPublicData }
      : { id: tenant.id, public: tenant.public ?? {} as TenantPublicData }

  const state = options.state ?? (publicTenant ? 'tenant' : 'apex')
  if (publicTenant && state !== 'tenant')
    throw new TypeError(`[nuxt-tenancy] mockTenant() was given the tenant "${publicTenant.id}" and the state "${state}". Pass \`null\` as the tenant for the state "${state}".`)

  // Only fields that the state has, so the mock cannot hold a resolution the
  // module never produces.
  const given: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(options)) {
    if (key === 'state' || value === undefined)
      continue
    if (key !== 'overridden' && !FIELDS[state].includes(key as keyof MockTenancyOptions))
      throw new TypeError(`[nuxt-tenancy] mockTenant() was given "${key}", which a resolution in the state "${state}" does not have. It takes ${FIELDS[state].map(field => `"${field}"`).join(', ')}.`)
    given[key] = value
  }
  if (state !== 'unknown' && given.host === null)
    throw new TypeError(`[nuxt-tenancy] mockTenant() was given the host \`null\`, which only an unknown host has.`)
  if (state === 'unknown' && (!options.host || options.reason === 'malformed-host') && (given.rootDomain !== undefined || given.subdomain !== undefined))
    throw new TypeError('[nuxt-tenancy] mockTenant() needs a host with reason "no-match" for "rootDomain" or "subdomain" on an unknown host.')

  if (state === 'tenant') {
    if (!publicTenant)
      throw new TypeError('[nuxt-tenancy] mockTenant() was given the state "tenant" without a tenant. Pass the tenant as the first argument.')
    const source = options.source ?? 'static'
    const label = options.subdomain ?? options.address?.subdomain ?? publicTenant.id.toLowerCase()
    const rootDomain = options.rootDomain ?? 'localhost'
    const host = options.host ?? options.address?.domain ?? `${label}.${rootDomain}`
    const relative = source === 'wildcard' || !!options.subdomain || !!options.address?.subdomain || (!options.host && !options.address?.domain)
    const address = options.address ?? (source === 'lookup' || !relative ? { domain: host } : { subdomain: label })
    if (source === 'lookup' && address.domain !== host)
      throw new TypeError('[nuxt-tenancy] A lookup match needs the exact host as its domain.')
    if (source === 'wildcard' && (address.subdomain !== publicTenant.id || host !== `${publicTenant.id}.${rootDomain}` || (options.isPrimary !== undefined && !options.isPrimary)))
      throw new TypeError('[nuxt-tenancy] A wildcard match needs its ID as the primary subdomain.')
    const place = relative ? { rootDomain, subdomain: label } : {}
    return {
      tenant: publicTenant,
      tenancy: { state, tenantId: publicTenant.id, host, source, address, isPrimary: true, ...place, ...given },
    }
  }
  if (state === 'unknown')
    return { tenant: null, tenancy: { state, tenantId: null, host: null, reason: 'no-match', ...given } }

  // An apex host is the root unless a label or a different root identifies an alias.
  const root = options.rootDomain ?? options.host ?? 'localhost'
  if (state === 'apex' && options.subdomain === undefined && (options.host === undefined || options.host === root)) {
    if (normalizeHost(root) !== root)
      throw new TypeError('[nuxt-tenancy] mockTenant() needs a normalised root domain for the apex.')
    return { tenant: null, tenancy: { state, tenantId: null, ...given, host: root, rootDomain: root } }
  }

  const [label, ...rest] = options.host?.split('.') ?? []
  const subdomain = options.subdomain ?? label ?? 'admin'
  const rootDomain = options.rootDomain ?? (options.host === undefined ? 'localhost' : rest.join('.'))
  const host = `${subdomain}.${rootDomain}`
  if (!isValidLabel(subdomain) || normalizeHost(rootDomain) !== rootDomain || normalizeHost(host) !== host || (options.host !== undefined && options.host !== host))
    throw new TypeError(`[nuxt-tenancy] mockTenant() needs a single subdomain and a root domain matching the "${state}" host, such as "admin.example.com".`)
  return { tenant: null, tenancy: { state, tenantId: null, ...given, host, rootDomain, subdomain } }
}
