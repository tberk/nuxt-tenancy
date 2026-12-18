import type { HostMatch, Tenant, TenantFetchOptions, TenantLookupResult, TenantRecordInput, TenantUrlOptions } from '#tenancy'
import type { RequestEvent } from 'nuxt/server'

declare const event: RequestEvent
// @ts-expect-error only the admission middleware resolves a request
void resolveTenancy(event)
const tenant: Tenant = requireTenant(event)
const tenancy = getTenancy(event)
if (tenancy?.state === 'tenant') {
  const source: 'static' | 'wildcard' | 'lookup' = tenancy.source
  const primary: boolean | null = tenancy.isPrimary
  void [source, primary, tenancy.address.domain]
  // @ts-expect-error provenance is immutable
  tenancy.source = 'lookup'
  // @ts-expect-error no ordered resolver name
  void tenancy.resolver
  // @ts-expect-error tenants have no path prefix
  void tenancy.pathPrefix
}
if (tenancy?.state === 'reserved') {
  tenancy.subdomain.toUpperCase()
  // @ts-expect-error reserved is a separate state
  void tenancy.reserved
}
tenant.public.name.toUpperCase()
// @ts-expect-error public fields on the server snapshot are read-only
tenant.public.name = 'Edited'
event.context.tenant?.private.plan.toUpperCase()
getTenant(event)?.private.plan.toUpperCase()
getTenants()?.[0]?.private.plan.toUpperCase()
// @ts-expect-error server fields moved under private
void tenant.plan
// @ts-expect-error plan has a literal union type
const trial: 'trial' = tenant.private.plan
void trial

const row = { id: 'other', public: { name: 'Other' }, private: { plan: 'pro' } } as const
const primary = { domain: 'other.test' }
const configured = { ...row, addresses: [primary] } as const satisfies TenantRecordInput
defineTenantResolver(async (address) => {
  const match: HostMatch = address
  const host: string = match.host
  const root: string | null = address.rootDomain
  const label: string | null = address.subdomain
  // @ts-expect-error lookup has no path
  void address.path
  // @ts-expect-error lookup has no event
  void address.event
  return host && root && label ? { ...row, primary } : null
})
// @ts-expect-error positional resolvers are no longer supported
defineTenantResolver((_host: string, _event: RequestEvent) => null)
// @ts-expect-error the short form also takes an address
defineTenantResolver((_host: string) => null)
defineTenantResolver({ resolve: () => null })
// @ts-expect-error wrong private field type
defineTenantResolver(() => ({ ...row, private: { plan: 'trial' } }))
// @ts-expect-error misses must be explicit
defineTenantResolver(() => undefined)
// @ts-expect-error a lookup must supply data even for a known ID
defineTenantResolver(() => 'acme')
// @ts-expect-error private data is missing
defineTenantResolver({ resolve: async () => ({ id: 'other', public: row.public }) })
// @ts-expect-error public data is missing
void ({ id: 'other', private: row.private } satisfies TenantLookupResult)
// @ts-expect-error lookup results cannot declare a static address list
void ({ ...row, addresses: [{ domain: 'other.test' }] } satisfies TenantLookupResult)

runWithTenant('acme', () => requireTenant().private.plan)
runWithTenant(tenant, () => requireTenant().private.plan)
runWithTenant(row, () => requireTenant().public.name)
runWithTenant(configured, () => requireTenant().public.name)
runWithTenant({ ...row, primary }, () => requireTenant().primary)
const options: TenantUrlOptions = { event, rootDomain: 'localhost', path: '/catalog' }
const link: string | null = getTenantUrl('globex', options)
const jobLink: string | null = getTenantUrl('globex')
const verified: Promise<string | null> = getVerifiedPrimaryUrl(event, { path: '/catalog' })
void [link, jobLink, verified]
// @ts-expect-error the event belongs in the options
getTenantUrl('globex', event)
// @ts-expect-error choose an explicit path
getVerifiedPrimaryUrl(event)
// @ts-expect-error the caller cannot select a root
getVerifiedPrimaryUrl(event, { path: '/', rootDomain: 'localhost' })
getTenantUrl(tenant, { event })
getTenantUrl(configured, { event })
getTenantUrl({ ...row, primary }, { event })
// @ts-expect-error a job cannot mix configured addresses and a lookup primary
runWithTenant({ ...configured, primary }, () => {})
// @ts-expect-error a link cannot mix configured addresses and a lookup primary
getTenantUrl({ ...configured, primary }, { event })
// @ts-expect-error a lookup primary does not replace required tenant data
getTenantUrl({ id: 'other', primary, private: row.private }, { event })
// @ts-expect-error a record without the required data is not an ID reference
getTenantUrl({ id: 'globex' }, { event })
// @ts-expect-error a job given a record needs the private data too
runWithTenant({ id: 'other', public: row.public, primary }, () => {})

defineTenantResolver({ resolve: () => row, cache: { maxEntries: 10, maxPending: 4, maxAge: 30, unknownMaxAge: 3 } })
// @ts-expect-error lookup caching is local
defineTenantResolver({ resolve: () => row, cache: { store: () => ({}) } })
void invalidateTenantLookup({ host: 'shop.test' })
void invalidateTenantLookup({ id: row.id })
void clearTenantLookupCache()
const stats = getTenantLookupCacheStats()
stats?.lookups.shared.toFixed()
// @ts-expect-error no shared store statistics
void stats?.lookups.store

const settings = useTenantStorage<{ online: boolean }>(event, 'data')
const saved: Promise<{ online: boolean } | null> = settings.getItem('settings')
void saved
// @ts-expect-error a tenant store cannot manage the underlying mount
void settings.getMount
// @ts-expect-error the value must match the storage type
void settings.setItem('settings', 'online')
const report = defineTenantCachedFunction(
  async (event: RequestEvent | undefined, month: string) => ({ id: requireTenant(event).id, month }),
  { name: 'report', maxAge: 60, getKey: async (_event, month) => month },
)
const result: Promise<{ id: string, month: string }> = runWithTenant(row, async () => {
  const name: string = tenantStorageKey('data', 'settings')
  await useTenantStorage<string>('data').setItem('name', name)
  return report(undefined, '2026-12')
})
void result
void report(event, '2026-12')
void tenantStorageKey(event, 'data', 'settings')
// @ts-expect-error a cache key must be a string
defineTenantCachedFunction(() => 'data', { getKey: () => 1 })

const init: TenantFetchOptions = { forwardHeaders: false, headers: { 'x-app': 'example' } }
const response: Promise<Response> = tenantFetch(event, '/api/catalog', init)
void response
// @ts-expect-error no arbitrary-host dispatch
void tenantFetchAs('globex.test', '/api/catalog')
// @ts-expect-error only GET requests are supported
void tenantFetch(event, '/api/catalog', { method: 'POST' })
// @ts-expect-error GET requests have no body
void tenantFetch(event, '/api/catalog', { body: 'data' })
// @ts-expect-error forwarding takes a boolean
void tenantFetch(event, '/api/catalog', { forwardHeaders: ['cookie'] })
// @ts-expect-error redirect handling is fixed
void tenantFetch(event, '/api/catalog', { redirect: 'follow' })
