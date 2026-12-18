import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

async function calls(): Promise<Record<string, number>> {
  return JSON.parse((await fetchWithHost('/api/calls', 'localhost')).body)
}

describe('lookup resolver', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/async', import.meta.url)),
  })

  it('keeps the bare root out of lookup', async () => {
    const res = await fetchWithHost('/api/tenant', 'localhost')
    expect(JSON.parse(res.body).tenancy).toMatchObject({ state: 'apex', rootDomain: 'localhost' })
    // Read the counter through a configured tenant so this request cannot increment it.
    const counts = await fetchWithHost('/api/calls', 'acme.localhost')
    expect(JSON.parse(counts.body).localhost).toBeUndefined()
  })

  it('resolves a tenant with data from server/tenancy.ts', async () => {
    const res = await fetchWithHost('/api/tenant', 'initech.localhost')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({
      tenant: { id: 'initech', primary: { domain: 'initech.localhost' }, public: { name: 'Initech' }, private: { secret: 'initech-server-only-secret' } },
      tenancy: { state: 'tenant', tenantId: 'initech', host: 'initech.localhost', source: 'lookup', address: { domain: 'initech.localhost' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'initech' },
    })
  })

  it('names the root domain only for a host below one', async () => {
    const initech = JSON.parse((await fetchWithHost('/api/tenant', 'initech.localhost')).body).tenancy
    expect(initech).toMatchObject({ rootDomain: 'localhost', subdomain: 'initech' })
    // A custom domain, found by the same resolver, is below no root domain.
    const hooli = JSON.parse((await fetchWithHost('/api/tenant', 'hooli.test')).body).tenancy
    expect(hooli).toEqual({ state: 'tenant', tenantId: 'hooli', host: 'hooli.test', source: 'lookup', address: { domain: 'hooli.test' }, isPrimary: true })
  })

  it('resolves a tenant id', async () => {
    const res = await fetchWithHost('/api/tenant', 'hooli.test')
    expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'hooli', public: {} }, tenancy: { source: 'lookup' } })
  })

  it('runs only after a directory miss', async () => {
    const res = await fetchWithHost('/api/tenant', 'acme.localhost')
    expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'acme' }, tenancy: { source: 'static' } })
    expect((await calls())['acme.localhost']).toBeUndefined()
  })

  it('gives the resolver the subdomain to look up', async () => {
    const res = await fetchWithHost('/api/tenant', 'umbrella.localhost')
    expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'umbrella', public: { name: 'Umbrella' } }, tenancy: { source: 'lookup' } })
  })

  it('keeps server-only data out of the page', async () => {
    const res = await fetchWithHost('/', 'initech.localhost')
    expect(res.body).toMatch(/<p id="tenant">\s*initech:Initech\s*<\/p>/)
    expect(res.body).not.toContain('initech-server-only-secret')
  })

  it('responds 404 to a host it does not know', async () => {
    const res = await fetchWithHost('/api/tenant', 'evil.com')
    expect(res.status).toBe(404)
  })

  it('calls the resolver once for concurrent requests to a host', async () => {
    // The resolver takes 100 ms, so these requests overlap. No other test asks
    // for this host.
    const responses = await Promise.all(Array.from({ length: 20 }, () => fetchWithHost('/api/tenant', 'globex.test:3000')))
    expect(responses.every(res => JSON.parse(res.body).tenant?.id === 'globex')).toBe(true)
    expect((await calls())['globex.test']).toBe(1)
  })

  it('caches the tenant for later requests', async () => {
    await fetchWithHost('/api/tenant', 'globex.test')
    await fetchWithHost('/api/tenant', 'GLOBEX.test.')
    expect((await calls())['globex.test']).toBe(1)
  })

  it('gives tenantFetch the same tenant from the cache', async () => {
    const res = await fetchWithHost('/api/tenant-fetch', 'globex.test')
    expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'globex' }, tenancy: { source: 'lookup' } })
    expect((await calls())['globex.test']).toBe(1)
  })

  it('looks an unknown host up again after unknownMaxAge', async () => {
    await fetchWithHost('/api/tenant', 'later.test')
    await fetchWithHost('/api/tenant', 'later.test')
    expect((await calls())['later.test']).toBe(1)
    await new Promise(resolve => setTimeout(resolve, 600))
    await fetchWithHost('/api/tenant', 'later.test')
    expect((await calls())['later.test']).toBe(2)
  })

  it('keeps the cache within maxEntries under a flood of unknown hosts', async () => {
    await fetchWithHost('/api/tenant', 'first.test')
    await Promise.all(Array.from({ length: 50 }, (_, i) => fetchWithHost('/api/tenant', `flood-${i}.test`)))
    // The cache holds 5 hosts, so the first host was dropped and is looked up
    // again, well within its unknownMaxAge.
    await fetchWithHost('/api/tenant', 'first.test')
    expect((await calls())['first.test']).toBe(2)
  })

  it('responds 500 when the resolver fails, and does not cache the failure', async () => {
    const first = await fetchWithHost('/api/tenant', 'broken.test')
    expect(first.status).toBe(500)
    const second = await fetchWithHost('/api/tenant', 'broken.test')
    expect(second.status).toBe(500)
    expect((await calls())['broken.test']).toBe(2)
  })

  it('stops failures before error rendering or response caching and retries each time', async () => {
    for (const host of ['broken.test', 'implicit.test', 'static-id.test', 'static-row.test', 'static-host.test', 'expanded.test']) {
      const before = (await calls())[host] ?? 0
      for (const path of ['/?token=private', '/api/cached', '/api/cached']) {
        const res = await fetchWithHost(path, host, { headers: { accept: 'text/html' } })
        expect(res.status, host).toBe(500)
        expect(res.headers.location).toBeUndefined()
        expect(res.headers['cache-control']).toBe('no-store')
        expect(res.body).toBe('Tenant Resolution Failed')
      }
      expect((await calls())[host]).toBe(before + 3)
    }
  })

  it('never calls the resolver for an excluded route, even on a broken host', async () => {
    const before = (await calls())['broken.test']
    const response = await fetchWithHost('/api/ignored', 'broken.test')
    expect(response.status).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ tenancy: null })
    expect((await calls())['broken.test']).toBe(before)
  })

  it('sanitizes lookup errors from URL checks', async () => {
    const response = await fetchWithHost('/api/link', 'acme.localhost')
    expect(response.status).toBe(500)
    expect(response.headers.location).toBeUndefined()
    expect(response.body).not.toContain('private database diagnostic')
  })

  it('keeps concurrent tenant snapshots immutable on fresh and cached reads', async () => {
    for (const [host, id, name] of [
      ['initech.localhost', 'initech', 'Initech'],
      ['umbrella.localhost', 'umbrella', 'Umbrella'],
    ] as const) {
      const snapshots = await Promise.all([fetchWithHost('/api/snapshot', host), fetchWithHost('/api/snapshot', host)])
      for (const result of snapshots)
        expect(JSON.parse(result.body)).toEqual({ id, name, frozen: true, mutable: false })
      const { tenant } = JSON.parse((await fetchWithHost('/api/tenant', host)).body)
      expect(tenant.private.secret).toBe(`${id}-server-only-secret`)
    }
  })

  it('never sends registered, apex or reserved hosts to lookup', async () => {
    for (const host of ['fixed.test', 'brand.eu.localhost', 'acme.eu.localhost', 'eu.localhost', 'www.eu.localhost', 'admin.eu.localhost']) {
      expect((await fetchWithHost('/api/tenant', host)).status).toBe(200)
      expect((await calls())[host]).toBeUndefined()
    }
  })

  it('supplies only a normalized address under the longest matching root', async () => {
    for (const [raw, host, rootDomain, subdomain] of [
      ['PROBE.EU.localhost.:3210', 'probe.eu.localhost', 'eu.localhost', 'probe'],
      ['probe.other.eu.localhost', 'probe.other.eu.localhost', 'eu.localhost', null],
      ['probe.test', 'probe.test', null, null],
    ] as const) {
      const response = await fetchWithHost('/api/tenant?secret=value', raw, { headers: { cookie: 'visitor=one' } })
      const { tenant } = JSON.parse(response.body)
      expect(JSON.parse(tenant.public.name)).toEqual({ host, rootDomain, subdomain })
    }
  })

  it('keeps the alias and the declared destination independent', async () => {
    const alias = await fetchWithHost('/api/tenant', 'alias.test')
    expect(JSON.parse(alias.body).tenancy).toMatchObject({ source: 'lookup', address: { domain: 'alias.test' }, isPrimary: false })
    expect(JSON.parse(alias.body).tenant).toEqual({ id: 'Org_1', primary: { domain: 'globex.test' }, public: {}, private: {} })
    const destination = await fetchWithHost('/api/tenant', 'globex.test')
    expect(JSON.parse(destination.body).tenant).toEqual({ id: 'globex', primary: { domain: 'globex.test' }, public: {}, private: {} })
    const bootstrap = await fetchWithHost('/__tenancy', 'alias.test')
    expect(JSON.parse(bootstrap.body).tenant).toEqual({ id: 'Org_1', public: {} })
    expect(bootstrap.body).not.toContain('globex.test')
  })

  it('gives the numbers of the cache with getTenantLookupCacheStats', async () => {
    const stats = async () => JSON.parse((await fetchWithHost('/api/cache-stats', 'localhost')).body)
    // A host of its own: a call of the resolver, then an answer from memory.
    await fetchWithHost('/api/tenant', 'stats.hooli.test')
    const before = await stats()
    expect(before).toMatchObject({ maxEntries: 5, maxAge: 60, unknownMaxAge: 0.5 })
    expect(Object.keys(before).sort()).toEqual(['entries', 'lookups', 'maxAge', 'maxEntries', 'maxPending', 'pending', 'unknownMaxAge'])
    expect(Object.keys(before.lookups).sort()).toEqual(['failed', 'memory', 'rejected', 'resolver', 'shared'])
    // The suite before this one filled the cache and made the resolver fail.
    expect(before.entries.hosts).toBeGreaterThanOrEqual(1)
    expect(before.entries.unknownHosts).toBeLessThanOrEqual(5)
    expect(before.lookups.failed).toBeGreaterThanOrEqual(2)
    expect(before.lookups.shared).toBeGreaterThanOrEqual(19)

    await fetchWithHost('/api/tenant', 'initech.localhost')
    await fetchWithHost('/api/tenant', 'initech.localhost')
    const after = await stats()
    expect(after.lookups.memory).toBeGreaterThanOrEqual(before.lookups.memory + 1)
    expect(JSON.stringify(after)).not.toContain('initech')
  })

  it('keeps cached routes apart per tenant', async () => {
    const initech = JSON.parse((await fetchWithHost('/api/cached', 'initech.localhost')).body)
    const hooli = JSON.parse((await fetchWithHost('/api/cached', 'hooli.test')).body)
    expect(initech.tenant).toBe('initech')
    expect(hooli.tenant).toBe('hooli')
  })
})
