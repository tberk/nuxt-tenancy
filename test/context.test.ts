import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

const json = async (path: string, host: string, headers: Record<string, string> = {}) =>
  JSON.parse((await fetchWithHost(path, host, { headers: headers })).body)

const html = { accept: 'text/html,application/xhtml+xml' }

async function updateRow(body: Record<string, unknown>) {
  const response = await fetchWithHost('/api/db', 'localhost', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
  })
  expect(response.status).toBe(200)
}

describe('tenant context and lifecycle', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/context', import.meta.url)),
    browser: true,
  })

  it('verifies lookup tenant URLs by host alone', async () => {
    expect(await json('/api/urls', 'localhost')).toEqual(['http://acme.test', null, 'http://globex.localhost'])
  })

  /** The `tenancy:resolved` app hook calls in the browser, once the tenant is known. */
  async function browserHookCalls(path: string, host: string): Promise<string[]> {
    const page = await createPage()
    const target = new URL(url(path))
    target.hostname = host
    await page.goto(target.href, { waitUntil: 'hydration' })
    await page.waitForFunction(() => (window as { hookCalls?: string[] }).hookCalls?.length)
    await page.waitForTimeout(100)
    const calls = await page.evaluate(() => (window as { hookCalls?: string[] }).hookCalls)
    await page.close()
    return calls ?? []
  }

  describe('www and reserved subdomains', () => {
    it('resolves www to the apex without asking the resolver', async () => {
      expect(await json('/api/whoami', 'www.example.com')).toMatchObject({
        tenant: null,
        tenancy: { state: 'apex', host: 'www.example.com', rootDomain: 'example.com', subdomain: 'www' },
      })
      expect(await json('/api/calls', 'localhost')).not.toHaveProperty('www')
    })

    it('recognizes a reserved subdomain without asking the resolver', async () => {
      expect(await json('/api/whoami', 'app.localhost')).toMatchObject({ tenant: null, tenancy: { state: 'reserved', subdomain: 'app' } })
      expect(await json('/api/calls', 'localhost')).not.toHaveProperty('app')
    })
  })

  describe('server hooks', () => {
    it('calls tenancy:resolved before the app\'s routes, for tenants and the apex', async () => {
      expect(await json('/api/whoami', 'globex.localhost')).toMatchObject({ tenant: 'globex', hooked: 'tenant:globex' })
      expect(await json('/api/whoami', 'localhost')).toMatchObject({ tenant: null, hooked: 'apex:' })
      expect(await json('/api/whoami', 'app.localhost')).toMatchObject({ hooked: 'reserved:app' })
    })

    it('does not call tenancy:resolved for a request outside the scope of a route rule', async () => {
      const scoped = await fetchWithHost('/api/apex-only', 'globex.localhost')
      expect(scoped.status).toBe(404)
      expect(scoped.headers['x-hooked']).toBeUndefined()
      // A path that does not exist is served by the app, so the hook runs.
      expect((await fetchWithHost('/api/missing', 'globex.localhost')).headers['x-hooked']).toBe('tenant:globex')
      expect((await fetchWithHost('/api/apex-only', 'localhost')).headers['x-hooked']).toBe('apex:')
    })

    it('calls tenancy:unknown for an unknown host', async () => {
      const res = await json('/api/whoami', 'nobody.localhost')
      expect(res).toMatchObject({ tenant: null, tenancy: { state: 'unknown' }, hooked: null })
      expect(await json('/api/unknown-hosts', 'localhost')).toContain('nobody.localhost')
    })

    it('calls tenancy:resolved for a page, and the app hook on the server', async () => {
      const res = await fetchWithHost('/', 'globex.localhost', { headers: html })
      expect(res.body).toMatch(/<p id="hook">\s*server:tenant:globex\s*<\/p>/)
    })
  })

  describe('app hook', () => {
    it('runs once in the browser on a server-rendered page', async () => {
      expect(await browserHookCalls('/', 'globex.localhost')).toEqual(['client:tenant:globex'])
    })

    it('runs once the browser fetched the tenant of a prerendered page', async () => {
      expect(await browserHookCalls('/prerendered', 'globex.localhost')).toEqual(['client:tenant:globex'])
    })

    it('runs on a page without server rendering', async () => {
      expect(await browserHookCalls('/spa', 'globex.localhost')).toEqual(['client:tenant:globex'])
      expect(await browserHookCalls('/spa', 'localhost')).toEqual(['client:apex:'])
    })
  })

  it.each(['acme.localhost', 'globex.localhost', 'nobody.example.com'])('leaves excluded requests empty on %s', async (host) => {
    expect(await json('/api/ignored/whoami', host)).toEqual({ tenant: null, tenancy: null, hooked: null })
  })

  describe('runWithTenant', () => {
    it('keeps concurrent tenants apart across awaits, nesting, storage and cached functions', async () => {
      const { results, outside, after } = await json('/api/task', 'localhost')
      expect(results).toEqual([
        { id: 'acme', seen: ['acme', 'acme', 'acme'], inner: 'initech', after: 'acme', job: 'job of acme', report: 'acme' },
        { id: 'globex', seen: ['globex', 'globex', 'globex'], inner: 'initech', after: 'globex', job: 'job of globex', report: 'globex' },
        { id: 'Acme:Corp', seen: ['Acme:Corp', 'Acme:Corp', 'Acme:Corp'], inner: 'initech', after: 'Acme:Corp', job: 'job of Acme:Corp', report: 'Acme:Corp' },
      ])
      expect(outside).toMatch(/needs a tenant/)
      expect(after).toBeNull()
    })

    it('does not leak into the request that ran it', async () => {
      expect(await json('/api/whoami', 'localhost')).toMatchObject({ contextTenant: null })
    })
  })

  describe('job and request boundaries', () => {
    const missing = expect.stringContaining('needs a tenant')
    const outside = [404, missing, missing, missing, expect.stringContaining('not in "tenants"')]

    it.each(['localhost', 'app.localhost', 'nobody.localhost'])('denies a tenantless event even inside a job on %s', async (host) => {
      expect(await json('/api/boundaries', host)).toEqual({
        outside,
        explicit: [404, 404, 404, 404],
        calls: [],
      })
    })

    it('never infers the current request and allows a valid bypass', async () => {
      expect(await json('/api/boundaries', 'upper.localhost')).toEqual({
        outside,
        explicit: [null, null, null, null],
        calls: ['bypass', 'body'],
      })
    })

    const lower = 'acme.localhost'
    const upper = 'upper.localhost'
    const lowerKey = 'data:isolation:acme:history:2026:entry'
    const upperKey = 'data:isolation:~41636d65:history:2026:entry'

    it('isolates transaction writes, metadata, listing, removal and clearing by exact ID', async () => {
      const probe = (host: string, action = '') => json(`/api/isolation?action=${action}`, host)
      await Promise.all([probe(lower, 'write'), probe(upper, 'write')])
      const expected = (id: string, name: string) => ({
        name, has: true, value: id, meta: id, keep: id, remove: id,
        keys: ['history2:keep', 'history:2026:entry', 'remove'],
        history: ['history:2026:entry'],
      })
      expect(await probe(lower)).toEqual(expected('acme', lowerKey))
      expect(await probe(upper)).toEqual(expected('Acme', upperKey))
      expect(await probe(upper, 'remove')).toMatchObject({ remove: null, has: true })
      expect(await probe(upper, 'partial')).toEqual({
        name: upperKey, has: false, value: null, meta: null, keep: 'Acme', remove: null, keys: ['history2:keep'], history: [],
      })
      expect(await probe(upper, 'clear')).toMatchObject({ keys: [], keep: null })
      expect(await probe(lower)).toEqual(expected('acme', lowerKey))
    })

    it('changes storage and function entries when a host switches between distinct opaque IDs', async () => {
      const host = 'opaque.localhost'
      const move = (id: string) => updateRow({ key: 'opaque', row: { id, public: { name: 'Opaque' } }, invalidate: { host } })
      const first = '\uD800'
      const second = '\uFFFD'
      // The v2 data mount can survive a previous test run.
      await move(second)
      await json('/api/storage-key?value=second', host)
      await move(first)
      const before = await json('/api/storage-key?value=first', host)
      expect(before.raw).toBe('first')
      const cached = await json('/api/cached', host)
      expect(cached.tenant).toBe(first)
      await move(second)
      expect(await json('/api/storage-key', host)).toEqual({ key: 'data:~efbfbd:note', raw: 'second' })
      expect((await json('/api/cached', host)).tenant).toBe(second)
      await move(first)
      expect(await json('/api/storage-key', host)).toEqual(before)
      expect(await json('/api/cached', host)).toEqual(cached)
    })

    it('keeps concurrent request and job fills apart, including identical async keys', async () => {
      await Promise.all([lower, upper].map(host => json('/api/isolation?action=write', host)))
      const pair = (key: string) => Promise.all([
        json(`/api/isolation?as=upper&key=${encodeURIComponent(key)}`, lower),
        json(`/api/isolation?as=acme&key=${encodeURIComponent(key)}`, upper),
      ])
      for (const key of ['daily?one', 'daily?two', '', '_']) {
        const [a, b] = await pair(key)
        expect(a.names).toEqual([lowerKey, upperKey])
        expect(b.names).toEqual([upperKey, lowerKey])
        expect(a.values).toEqual(['acme', 'Acme'])
        expect(b.values).toEqual(['Acme', 'acme'])
        for (const cache of ['standard', 'custom']) {
          expect(a[cache]).toMatchObject([{ tenant: 'acme', key }, { tenant: 'Acme', key }])
          expect(b[cache]).toMatchObject([{ tenant: 'Acme', key }, { tenant: 'acme', key }])
        }
        expect(a.custom).toEqual([...b.custom].reverse())
        expect(await pair(key)).toEqual([a, b])
      }
    })
  })

  describe('getTenants', () => {
    it('is null without a tenants list', async () => {
      expect(await json('/api/tenants', 'acme.localhost')).toEqual({ tenants: null })
    })
  })

  describe('tenant storage', () => {
    it('keeps each tenant\'s keys apart', async () => {
      await json('/api/storage?value=acme-note', 'acme.localhost')
      await json('/api/storage?value=globex-note', 'globex.localhost')
      expect(await json('/api/storage', 'acme.localhost')).toMatchObject({ value: 'acme-note' })
      expect(await json('/api/storage', 'globex.localhost')).toMatchObject({ value: 'globex-note' })
      expect(await json('/api/storage', 'initech.localhost')).toMatchObject({ value: null })
    })

    it('lists only the tenant\'s own keys', async () => {
      await json('/api/storage?value=x&key=deep:nested', 'acme.localhost')
      const { keys } = await json('/api/storage', 'acme.localhost')
      expect(keys).toContain('note')
      expect(keys).toContain('deep:nested')
      expect(keys.every((key: string) => !key.includes('globex'))).toBe(true)
    })

    it('clears only the tenant\'s own keys', async () => {
      await json('/api/storage?value=a&key=cleared:one', 'initech.localhost')
      await json('/api/storage?value=b&key=kept', 'initech.localhost')
      await json('/api/storage?value=globex-kept&key=cleared:one', 'globex.localhost')
      expect((await json('/api/storage?clear=cleared', 'initech.localhost')).keys).toEqual(['kept'])
      expect((await json('/api/storage?clear=', 'initech.localhost')).keys).toEqual([])
      expect(await json('/api/storage?key=cleared:one', 'globex.localhost')).toMatchObject({ value: 'globex-kept' })
    })

    it('fails without a tenant instead of writing shared keys', async () => {
      expect((await fetchWithHost('/api/storage?value=x', 'localhost')).status).toBe(404)
    })
  })

  describe('tenant storage keys', () => {
    it('names the key that tenant storage writes, per tenant', async () => {
      expect(await json('/api/storage-key?value=acme-row', 'acme.localhost')).toEqual({ key: 'data:acme:note', raw: 'acme-row' })
      expect(await json('/api/storage-key?value=globex-row', 'globex.localhost')).toEqual({ key: 'data:globex:note', raw: 'globex-row' })
      expect(await json('/api/storage-key', 'acme.localhost')).toEqual({ key: 'data:acme:note', raw: 'acme-row' })
    })

    it('writes the key as Nitro\'s storage does', async () => {
      expect(await json(`/api/storage-key?value=nested&key=${encodeURIComponent('/a/b::c?x')}`, 'acme.localhost')).toEqual({ key: 'data:acme:a:b:c', raw: 'nested' })
    })

    it('encodes a tenant id that could reach another tenant\'s keys', async () => {
      // As a plain id, `acme:note` with the key `x` would be `data:acme:note:x`, below acme.
      const res = await json('/api/storage-key?value=other-row&key=x&as=nested', 'localhost')
      expect(res).toEqual({ key: 'data:~61636d653a6e6f7465:x', raw: 'other-row' })
      expect((await json('/api/storage', 'acme.localhost')).keys).not.toContain('note:x')
    })

    it('fails without a tenant or a key', async () => {
      expect((await fetchWithHost('/api/storage-key', 'localhost')).status).toBe(404)
      expect((await fetchWithHost('/api/storage-key?key=%3A', 'acme.localhost')).status).toBe(500)
    })
  })

  describe('tenant cached functions', () => {
    it('isolates omitted, undefined and explicit cache names across tenants', async () => {
      const read = (tenant: string) => json('/api/cache-names', tenant + '.localhost')
      const acme = await read('acme')
      const globex = await read('globex')
      for (const [tenant, entries] of Object.entries({ acme, globex })) {
        expect(entries).toMatchObject([{ tenant }, { tenant }, { tenant }])
        expect(await read(tenant)).toEqual(entries)
      }
    })

    it('caches per tenant, even with the same key', async () => {
      const acme = await json('/api/cached', 'acme.localhost')
      const globex = await json('/api/cached', 'globex.localhost')
      expect(acme).toMatchObject({ tenant: 'acme', name: 'monthly' })
      expect(globex).toMatchObject({ tenant: 'globex', name: 'monthly' })
      expect(await json('/api/cached', 'acme.localhost')).toEqual(acme)
    })

    it('shares one call per tenant among concurrent requests', async () => {
      const results = await Promise.all(['initech', 'hooli', 'initech', 'hooli'].map(id => json('/api/cached', `${id}.localhost`)))
      expect(results.map(result => result.tenant)).toEqual(['initech', 'hooli', 'initech', 'hooli'])
      expect(results.map(result => result.run)).toEqual([1, 1, 1, 1])
    })

    it('fails without a tenant', async () => {
      expect((await fetchWithHost('/api/cached', 'localhost')).status).toBe(404)
    })

    it('shares an entry between a call with the event and one in runWithTenant()', async () => {
      const acme = await json('/api/cached', 'acme.localhost')
      // The same function, called without an event as acme, from a request of globex.
      const { context } = await json('/api/cached-as?as=acme', 'globex.localhost')
      expect(context).toEqual(acme)
    })
  })

  describe('runWithTenant in a request', () => {
    it('reads the other tenant without the event, and the request\'s own with it', async () => {
      await json('/api/storage?value=acme-note', 'acme.localhost')
      await json('/api/storage?value=globex-note', 'globex.localhost')
      const res = await json('/api/cached-as?as=acme', 'globex.localhost')
      expect(res.tenant).toEqual({ context: 'acme', event: 'globex' })
      expect(res.storage).toEqual({ context: 'acme-note', event: 'globex-note' })
      expect(res.context.tenant).toBe('acme')
      expect(res.event.tenant).toBe('globex')
    })
  })

  describe('lookup cache invalidation', () => {
    it('keeps new owners isolated from late answers and bounds detached work', async () => {
      const control = async (action = 'stats', key = '') =>
        JSON.parse((await fetchWithHost(`/api/lookup?action=${action}&key=${key}`, 'localhost', { method: 'POST' })).body)
      const shop = 'shop.localhost'
      const acme = { id: 'acme', public: { name: 'Acme' } }
      const globex = { id: 'globex', public: { name: 'Globex' } }
      const before = await control('clear')
      await updateRow({ key: 'shop', row: acme })
      for (const key of ['shop', 'globex', 'missing'])
        await control('hold', key)
      const first = json('/api/whoami', shop)
      const second = json('/api/whoami', 'globex.localhost')
      const third = json('/api/whoami', 'missing.localhost')
      try {
        await expect.poll(async () => (await control()).pending).toBe(3)
        await updateRow({ key: 'shop', row: globex, invalidate: { host: 'SHOP.localhost:443' } })
        const full = await fetchWithHost('/api/whoami', shop)
        expect(full.status).toBe(500)
        expect(full.headers['cache-control']).toBe('no-store')
        expect(full.body).toBe('Tenant Resolution Failed')
        expect((await control()).lookups.rejected).toBe(before.lookups.rejected + 1)
      }
      finally {
        await control('release')
      }
      expect(await first).toMatchObject({ tenant: 'acme' })
      expect(await second).toMatchObject({ tenant: 'globex' })
      expect(await third).toMatchObject({ tenant: null })
      expect((await control()).entries).toEqual({ hosts: 1, unknownHosts: 1 })
      expect(await json('/api/whoami', shop)).toMatchObject({ tenant: 'globex' })
      expect(await json('/api/whoami', 'acme.localhost')).toMatchObject({ tenant: 'acme' })
      expect(await json('/api/whoami', shop)).toMatchObject({ tenant: 'globex' })
      expect((await json('/api/calls', 'localhost')).shop).toBe(2)
    })

    it('drops a tenant by id', async () => {
      expect(await json('/api/whoami', 'initech.localhost')).toMatchObject({ tenant: 'initech' })
      // Without invalidation the cached answer stays.
      await updateRow({ key: 'initech', row: null })
      expect(await json('/api/whoami', 'initech.localhost')).toMatchObject({ tenant: 'initech' })
      await updateRow({ key: 'initech', row: null, invalidate: { id: 'initech' } })
      expect(await json('/api/whoami', 'initech.localhost')).toMatchObject({ tenant: null, tenancy: { state: 'unknown' } })
    })

    it('drops a host', async () => {
      expect(await json('/api/whoami', 'umbrella.localhost')).toMatchObject({ tenant: null })
      await updateRow({ key: 'umbrella', row: { id: 'umbrella', public: { name: 'Umbrella' } }, invalidate: { host: 'umbrella.localhost' } })
      expect(await json('/api/whoami', 'umbrella.localhost')).toMatchObject({ tenant: 'umbrella' })
    })
  })

  it.each(['acme.localhost', 'acme.test', 'hooli.localhost', 'globex.localhost'])('serves %s directly regardless of site.url', async (host) => {
    for (const method of ['GET', 'HEAD'] as const) {
      const res = await fetchWithHost('/about?tab=1', host, { method, headers: html })
      expect(res.status).toBe(200)
      expect(res.headers.location).toBeUndefined()
      expect(String(res.headers.vary)).not.toMatch(/\baccept\b(?!-)/i)
      if (method === 'GET')
        expect(res.body).toContain(host.split('.')[0])
    }
    for (const path of ['/api/apex-only', '/api/missing']) {
      const page = await fetchWithHost(path, host, { headers: html })
      expect(page.status).toBe(404)
      expect(page.headers.location).toBeUndefined()
    }
  })
})
