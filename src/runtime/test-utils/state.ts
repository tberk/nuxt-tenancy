import { validResponse } from '../app/validate'
import { isPlainObject, normalizeData } from '../shared/directory'
import { normalizeHost, normalizeLabel } from '../shared/host'
import { getHostPlace, matchHost } from '../shared/resolve'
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
  /** The normalised host. `null` models a malformed host. */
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
  const { state = tenant === null ? 'apex' : 'tenant' } = options
  if (!Object.hasOwn(FIELDS, state))
    throw new TypeError('[nuxt-tenancy] mockTenant() needs a tenant, apex, reserved or unknown state.')
  if (tenant !== null && state !== 'tenant')
    throw new TypeError(`[nuxt-tenancy] mockTenant() was given a tenant and the state "${state}". Pass \`null\` as the tenant for the state "${state}".`)
  for (const [key, value] of Object.entries(options)) {
    if (key !== 'state' && key !== 'overridden' && value !== undefined && !FIELDS[state].includes(key as keyof MockTenancyOptions))
      throw new TypeError(`[nuxt-tenancy] mockTenant() was given "${key}", which a resolution in the state "${state}" does not have.`)
  }

  const { host, rootDomain, subdomain, reason, overridden } = options
  if (state !== 'unknown' && host === null)
    throw new TypeError('[nuxt-tenancy] mockTenant() was given the host `null`, which only an unknown host has.')
  // Only the server sees malformed hosts. Keep this explicit mock separate
  // from the snapshots that can reach the app in continue mode.
  if (state === 'unknown' && (host === null || reason === 'malformed-host')) {
    if (host != null || (reason !== undefined && reason !== 'malformed-host') || rootDomain !== undefined || subdomain !== undefined || overridden !== undefined)
      throw new TypeError('[nuxt-tenancy] A malformed host has a null host and no "rootDomain", "subdomain" or override.')
    return { tenant: null, tenancy: { state, tenantId: null, host: null, reason: 'malformed-host' } }
  }

  if (state === 'unknown' && host === undefined && (rootDomain !== undefined || subdomain !== undefined))
    throw new TypeError('[nuxt-tenancy] Supply the unknown host when setting "rootDomain" or "subdomain".')

  const snapshot = mockResolution(tenant, state, options)
  if (!validResponse(snapshot, snapshot.tenancy.host, false))
    throw new TypeError(`[nuxt-tenancy] Inconsistent "${state}" mock. Check the normalised host, root, subdomain, matched address and primary status.`)

  // A test can model development simulation independently of import.meta.dev.
  if (overridden === undefined)
    return snapshot
  if (!isPlainObject(overridden) || Object.keys(overridden).length !== 1 || typeof overridden.host !== 'string' || normalizeHost(overridden.host) !== overridden.host)
    throw new TypeError('[nuxt-tenancy] mockTenant() needs a normalised real host in "overridden".')
  return { ...snapshot, tenancy: { ...snapshot.tenancy, overridden } }
}

// Fill in only the fields implied by the supplied address. The same check as
// hydration narrows this candidate to a public snapshot before installation.
function mockResolution(input: MockTenantInput | null, state: Tenancy['state'], options: MockTenancyOptions) {
  const { address, source = 'static', isPrimary = true } = options
  const tenant = input === null ? null : mockPublicTenant(input)
  const explicit = options.host ?? address?.domain
  const label = options.subdomain ?? address?.subdomain
  const relative = label !== undefined || state === 'reserved' || source === 'wildcard'
  let root = options.rootDomain
  let host = explicit
  if (host === undefined) {
    root ??= 'localhost'
    if (state === 'apex' && label === undefined) {
      host = root
    }
    else {
      const prefix = label ?? (tenant ? normalizeLabel(tenant.id) : state === 'reserved' ? 'admin' : 'missing')
      if (!prefix)
        throw new TypeError('[nuxt-tenancy] Supply a valid subdomain or an explicit mock host.')
      host = `${prefix}.${root}`
    }
  }
  else if (root === undefined) {
    if (relative)
      root = host.split('.').slice(1).join('.')
    else if (state === 'apex')
      root = host
  }

  if (source === 'lookup' && address !== undefined && address.domain !== host)
    throw new TypeError('[nuxt-tenancy] A lookup match needs the exact host as its domain.')
  const match = matchHost(host, root === undefined ? [] : [root])
  if ((match.rootDomain ?? undefined) !== root || (label !== undefined && match.subdomain !== label))
    throw new TypeError('[nuxt-tenancy] The mock "rootDomain" and "subdomain" must match the host.')
  const place = { host, ...getHostPlace(match) }
  if (state === 'tenant') {
    if (!tenant)
      throw new TypeError('[nuxt-tenancy] mockTenant() was given the state "tenant" without a tenant. Pass the tenant as the first argument.')
    const exact = source === 'lookup' || (explicit !== undefined && !relative)
    const matched = address ?? (exact ? { domain: host } : { subdomain: match.subdomain })
    if (source === 'wildcard' && (matched.subdomain !== tenant.id || !isPrimary || Object.keys(tenant.public).length))
      throw new TypeError('[nuxt-tenancy] A wildcard match needs its ID as the primary subdomain and empty public data.')
    return { tenant, tenancy: { state, tenantId: tenant.id, source, address: matched, isPrimary, ...place } }
  }
  const { reason = 'no-match' } = options
  return { tenant, tenancy: { state, tenantId: null, ...place, ...(state === 'unknown' && { reason }) } }
}

function mockPublicTenant(input: MockTenantInput): PublicTenant {
  const id = typeof input === 'string' ? input : input?.id
  if (typeof id !== 'string' || !id || id.trim() !== id)
    throw new TypeError('[nuxt-tenancy] mockTenant() needs a nonempty ID without surrounding whitespace.')
  const data = typeof input === 'string' || input.public === undefined ? {} : input.public
  if (!isPlainObject(data))
    throw new TypeError('[nuxt-tenancy] mockTenant() needs a plain object for "public".')
  const fields = normalizeData(data, (problem) => {
    throw new TypeError(`[nuxt-tenancy] mockTenant() received ${problem}`)
  })
  return { id, public: fields as TenantPublicData }
}
