import type { BareTenantId, PublicFields, PublicTenant, Tenancy, TenancyState, TenantPublicData, TenantResolverName } from '../shared/types'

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
  /** The resolver that found the tenant. @default 'subdomain' */
  resolver?: TenantResolverName
  /** The root domain the host is, or is below. */
  rootDomain?: string
  /** The single label under the root domain. */
  subdomain?: string
  /** The path prefix of a tenant found by the `path` resolver. */
  pathPrefix?: string
  /** Marks a host in `reservedSubdomains`, which has no tenant. */
  reserved?: true
  /** Why an unknown host has no tenant. @default 'no-match' */
  reason?: 'malformed-host' | 'no-match'
}

/** The fields each state takes, besides `state`. */
const FIELDS: Record<Tenancy['state'], readonly (keyof MockTenancyOptions)[]> = {
  tenant: ['host', 'resolver', 'rootDomain', 'subdomain', 'pathPrefix'],
  apex: ['host', 'rootDomain', 'subdomain', 'reserved'],
  unknown: ['host', 'reason', 'rootDomain', 'subdomain'],
}

/** The tenancy state that `mockTenant` sets. */
export function createMockState(tenant: MockTenantInput | null, options: MockTenancyOptions = {}): TenancyState {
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
  if (!publicTenant && state === 'tenant')
    throw new TypeError('[nuxt-tenancy] mockTenant() was given the state "tenant" without a tenant. Pass the tenant as the first argument.')

  // Only fields that the state has, so the mock cannot hold a resolution the
  // module never produces.
  const given: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(options)) {
    if (key === 'state' || value === undefined)
      continue
    if (!FIELDS[state].includes(key as keyof MockTenancyOptions))
      throw new TypeError(`[nuxt-tenancy] mockTenant() was given "${key}", which a resolution in the state "${state}" does not have. It takes ${FIELDS[state].map(field => `"${field}"`).join(', ')}.`)
    given[key] = value
  }
  if (state !== 'unknown' && given.host === null)
    throw new TypeError(`[nuxt-tenancy] mockTenant() was given the host \`null\`, which only an unknown host has.`)
  if (state === 'unknown' && (!options.host || options.reason === 'malformed-host') && (given.rootDomain !== undefined || given.subdomain !== undefined))
    throw new TypeError('[nuxt-tenancy] mockTenant() needs a host with reason "no-match" for "rootDomain" or "subdomain" on an unknown host.')

  if (publicTenant) {
    const resolver = options.resolver ?? 'subdomain'
    return {
      tenant: publicTenant,
      tenancy: { ...defaultTenantResolution(publicTenant.id, resolver, options.host), ...given, state, tenantId: publicTenant.id, resolver } as Tenancy,
    }
  }
  const defaults = state === 'unknown'
    ? { host: null, reason: 'no-match' }
    : { host: 'localhost', ...options.host === undefined && { rootDomain: 'localhost' } }
  return { tenant: null, tenancy: { ...defaults, ...given, state, tenantId: null } as Tenancy }
}

/**
 * Where a tenant of each resolver is served by default, on `localhost` as in
 * development. A given host leaves out the root domain and subdomain, which
 * come from the host.
 */
function defaultTenantResolution(id: string, resolver: TenantResolverName, host: string | null | undefined): Record<string, unknown> {
  if (resolver === 'path')
    return { host: 'localhost', ...host === undefined && { rootDomain: 'localhost' }, pathPrefix: `/${id}` }
  if (host !== undefined)
    return {}
  switch (resolver) {
    case 'customDomain':
      return { host: `${id}.test` }
    case 'header':
      return { host: 'localhost', rootDomain: 'localhost' }
    default:
      return { host: `${id}.localhost`, rootDomain: 'localhost', subdomain: id }
  }
}
