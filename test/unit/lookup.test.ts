import { describe, expect, it, vi } from 'vitest'
import { createTenantLookup, defineTenantResolver } from '../../src/runtime/server/lookup'
import type { TenantLookupResult, TenantResolverDefinition } from '../../src/runtime/server/lookup'
import { matchHost, resolveOptions, TenancyConfigError } from '../../src/runtime/shared'
import { createStorage, prefixStorage } from 'unstorage'

const address = (host: string) => matchHost(host, ['example.com'])

function cyclic() {
  const data: Record<string, unknown> = {}
  data.self = data
  return data
}

function clock() {
  let time = 0
  return { now: () => time, advance: (ms: number) => void (time += ms) }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('defineTenantResolver', () => {
  it('accepts a function alone', () => {
    const resolve = () => null
    expect(defineTenantResolver(resolve)).toEqual({ resolve })
  })

  it('keeps an object as it is', () => {
    const definition = { resolve: () => null, cache: false as const }
    expect(defineTenantResolver(definition)).toBe(definition)
  })
})

describe('dynamic ownership', () => {
  const directory = resolveOptions({
    rootDomains: ['example.com', 'eu.example.com'],
    tenants: ['Acme', { id: 'Org_1', addresses: [{ domain: 'fixed.test' }, { domain: 'brand.eu.example.com' }] }],
    reservedSubdomains: ['admin'],
  }, true)

  it.each([
    'Acme', { id: 'Org_1' },
    ...[
      null, {}, { domain: '' }, { domain: 'other.test:80' }, { domain: '127.1' },
      { domain: 'other.test', subdomain: 'shop' }, { domain: 'other.test', extra: true },
      { subdomain: 'a.b' }, { subdomain: 'eu' }, { subdomain: 'ADMIN' }, { subdomain: 'www' },
      { subdomain: 'acme' }, { subdomain: 'Brand' }, { domain: 'FIXED.test.' },
      { domain: 'eu.example.com' }, { domain: 'ACME.eu.example.com' },
      { domain: 'www.eu.example.com' }, { domain: 'admin.example.com' },
    ].map(primary => ({ id: 'other', primary })),
  ])('rejects %j before caching and permits a corrected answer', async (invalid) => {
    const resolve = vi.fn().mockReturnValueOnce(invalid).mockReturnValue('acme')
    const cache = createTenantLookup({ resolve }, { directory })
    await expect(cache.lookup(address('shop.example.com'))).rejects.toThrow(TypeError)
    expect(cache.size).toBe(0)
    expect(await cache.lookup(address('shop.example.com'))).toEqual({
      id: 'acme', public: {}, private: {}, primary: { domain: 'shop.example.com' },
    })
  })

  it.each([[], ['127.0.0.1'], ['a.'.repeat(124) + 'test']])('rejects unavailable expansions under %j', async (...rootDomains) => {
    const directory = resolveOptions({ rootDomains, apexSubdomains: [] }, true)
    const lookup = createTenantLookup(() => ({ id: 'other', primary: { subdomain: 'shop' } }), { directory })
    await expect(lookup.lookup(address('alias.test'))).rejects.toThrow(TypeError)
  })

  it('isolates nested data, even when two rows share application objects', async () => {
    const shared = { colors: [{ name: 'blue' }], absent: undefined }
    const primary = { subdomain: 'SHOP' }
    const lookup = createTenantLookup(defineTenantResolver(({ host }) => ({
      id: host, public: { shared }, private: { shared }, site: { name: host }, primary,
    })), { directory })
    const first = await lookup.lookup(address('one.test'))
    shared.colors[0]!.name = 'red'
    primary.subdomain = 'OTHER'
    const second = await lookup.lookup(address('two.test'))
    expect(first).toMatchObject({ id: 'one.test', primary: { subdomain: 'shop' } })
    expect(second).toMatchObject({ id: 'two.test', primary: { subdomain: 'other' } })
    for (const data of [first!.public, first!.private]) {
      const snapshot = (data as { shared: typeof shared }).shared
      expect(snapshot).toStrictEqual({ colors: [{ name: 'blue' }] })
      expect(Object.isFrozen(snapshot.colors)).toBe(true)
      expect(Reflect.set(snapshot.colors[0]!, 'name', 'green')).toBe(false)
    }
    expect(second!.private).toEqual({ shared: { colors: [{ name: 'red' }] } })
    expect(Object.isFrozen(first!.primary)).toBe(true)
    expect(Object.isFrozen(first!.site)).toBe(true)
    expect(await lookup.lookup(address('one.test'))).toBe(first)
  })
})

describe('createTenantLookup', () => {
  it('returns the tenant id the resolver found', async () => {
    const { lookup } = createTenantLookup(defineTenantResolver(({ host }) => host === 'acme.io' ? 'acme' : null))
    expect(await lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
    expect(await lookup(address('evil.com'))).toBeNull()
  })

  it('passes only the normalized address', async () => {
    const resolve = vi.fn(() => null)
    const { lookup } = createTenantLookup({ resolve })
    await lookup(address('acme.example.com'))
    await lookup(address('acme.io'))
    expect(resolve.mock.calls).toEqual([
      [{ host: 'acme.example.com', rootDomain: 'example.com', subdomain: 'acme' }],
      [{ host: 'acme.io', rootDomain: null, subdomain: null }],
    ])
  })

  it('returns a frozen copy of a tenant with data', async () => {
    const row = { id: 'acme', public: { name: 'Acme', theme: { color: 'red' } }, private: { plan: 'pro' } }
    const { lookup } = createTenantLookup(() => row)
    const tenant = await lookup(address('acme.io'))
    expect(tenant).toEqual({ ...row, primary: { domain: 'acme.io' } })
    expect(tenant).not.toBe(row)
    expect(Object.isFrozen(tenant)).toBe(true)
    expect(Object.isFrozen((tenant as typeof row).public.theme)).toBe(true)
    expect(Object.isFrozen((tenant as typeof row).private)).toBe(true)
    expect(Object.isFrozen(row.private)).toBe(false)
    expect(Object.isFrozen(row)).toBe(false)
  })

  it('fills omitted public and private data', async () => {
    const { lookup } = createTenantLookup(() => ({ id: 'acme' }))
    expect(await lookup(address('acme.io'))).toEqual({ id: 'acme', public: {}, private: {}, primary: { domain: 'acme.io' } })
  })

  it('ignores undefined address fields and keeps a lookup primary', async () => {
    const primary = { domain: 'acme.io' }
    const { lookup } = createTenantLookup(() => ({ id: 'acme', addresses: undefined, primary }))
    expect(await lookup(address('acme.io'))).toStrictEqual({ id: 'acme', public: {}, private: {}, primary })
  })

  it('directs a resolver with static addresses to the primary field', async () => {
    const { lookup } = createTenantLookup(() => ({ id: 'acme', addresses: [{ domain: 'acme.io' }] } as never))
    await expect(lookup(address('acme.io'))).rejects.toThrow(/The tenant resolver returned tenant "acme" with an "addresses" field.*"primary"/)
  })

  it.each([
    ['an implicit miss', undefined],
    ['whitespace around a bare ID', ' acme'],
    ['whitespace around a record ID', { id: 'acme ' }],
    ['nested non-JSON data', { id: 'acme', private: { plans: new Map() } }],
    ['a non-finite value', { id: 'acme', public: { amount: Infinity } }],
    ['a circular record', { id: 'acme', site: cyclic() }],
    ['an undefined array entry', { id: 'acme', private: { values: [undefined] } }],
    ['a sparse array', { id: 'acme', public: { values: Array(1) } }],
    ['private data that is null', { id: 'acme', private: null }],
    ['private data that is a list', { id: 'acme', private: [] }],
    ['a misplaced field', { id: 'acme', plan: 'pro' }],
    ['a date as site config', { id: 'acme', site: new Date() }],
    ['an empty id', ' '],
    ['a number', 42],
    ['an object without an id', { public: {} }],
    ['public data that is not an object', { id: 'acme', public: 'Acme' }],
    ['public data that is null', { id: 'acme', public: null }],
    ['public data that is a list', { id: 'acme', public: ['Acme'] }],
    ['site config that is not an object', { id: 'acme', site: 'Acme' }],
    ['site config that is null', { id: 'acme', site: null }],
    ['site config that is a list', { id: 'acme', site: ['Acme'] }],
    ['a list', ['acme']],
  ])('rejects %s', async (_, result) => {
    const { lookup } = createTenantLookup(() => result as TenantLookupResult)
    await expect(lookup(address('acme.io'))).rejects.toThrow(TypeError)
  })

  it.each([
    ['nothing', undefined],
    ['an object without resolve', { cache: false }],
    ['a string', 'acme'],
  ])('rejects a definition that is %s', (_, input) => {
    expect(() => createTenantLookup(input)).toThrow(TenancyConfigError)
  })

  it.each([true, null, 60])('rejects the cache option %j', (cache) => {
    expect(() => createTenantLookup({ resolve: () => null, cache } as never)).toThrow(/must be an object or false/)
  })

  it.each([
    [{ maxAge: -1 }],
    [{ maxEntries: Number.NaN }],
    [{ unknownMaxAge: '10' }],
  ])('rejects the cache options %j', (cache) => {
    expect(() => createTenantLookup({ resolve: () => null, cache } as TenantResolverDefinition)).toThrow(/must be a number of 0 or more/)
  })

  describe('in-flight deduplication', () => {
    it('calls the resolver once for concurrent requests to a host', async () => {
      const pending = deferred<string>()
      const resolve = vi.fn(() => pending.promise)
      const { lookup } = createTenantLookup({ resolve, cache: false })
      const results = Promise.all(Array.from({ length: 10 }, () => lookup(address('acme.io'))))
      pending.resolve('acme')
      expect(await results).toEqual(Array.from({ length: 10 }, () => expect.objectContaining({ id: 'acme' })))
      expect(resolve).toHaveBeenCalledTimes(1)
    })

    it('calls the resolver once per host', async () => {
      const resolve = vi.fn(async ({ host }: { host: string }) => host)
      const { lookup } = createTenantLookup({ resolve, cache: false })
      await Promise.all([lookup(address('a.io')), lookup(address('b.io')), lookup(address('a.io'))])
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('shares a failure among concurrent requests and does not keep it', async () => {
      const resolve = vi.fn()
        .mockRejectedValueOnce(new Error('database down'))
        .mockResolvedValueOnce('acme')
      const lookup = createTenantLookup({ resolve })
      const results = await Promise.allSettled([lookup.lookup(address('acme.io')), lookup.lookup(address('acme.io'))])
      expect(results.map(result => result.status)).toEqual(['rejected', 'rejected'])
      expect(resolve).toHaveBeenCalledTimes(1)
      expect(lookup.size).toBe(0)
      expect(await lookup.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('turns a resolver that throws synchronously into a rejection', async () => {
      const { lookup } = createTenantLookup(() => {
        throw new Error('boom')
      })
      await expect(lookup(address('acme.io'))).rejects.toThrow('boom')
    })
  })

  describe('cache', () => {
    it('keeps a tenant for maxAge', async () => {
      const time = clock()
      const resolve = vi.fn(() => 'acme')
      const { lookup } = createTenantLookup({ resolve, cache: { maxAge: 1 } }, time)
      await lookup(address('acme.io'))
      time.advance(999)
      await lookup(address('acme.io'))
      expect(resolve).toHaveBeenCalledTimes(1)
      time.advance(1)
      await lookup(address('acme.io'))
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('keeps a host without a tenant for the shorter unknownMaxAge', async () => {
      const time = clock()
      const resolve = vi.fn(() => null)
      const { lookup } = createTenantLookup({ resolve, cache: { maxAge: 60, unknownMaxAge: 0.1 } }, time)
      await lookup(address('evil.com'))
      time.advance(99)
      await lookup(address('evil.com'))
      expect(resolve).toHaveBeenCalledTimes(1)
      time.advance(1)
      await lookup(address('evil.com'))
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('uses defaults of 60 seconds for tenants and 10 seconds for unknown hosts', async () => {
      const time = clock()
      const resolve = vi.fn(({ host }: { host: string }) => host === 'acme.io' ? 'acme' : null)
      const { lookup } = createTenantLookup({ resolve }, time)
      await Promise.all([lookup(address('acme.io')), lookup(address('evil.com'))])
      time.advance(10_000)
      await Promise.all([lookup(address('acme.io')), lookup(address('evil.com'))])
      expect(resolve.mock.calls.map(([{ host }]) => host)).toEqual(['acme.io', 'evil.com', 'evil.com'])
      time.advance(50_000)
      await lookup(address('acme.io'))
      expect(resolve).toHaveBeenCalledTimes(4)
    })

    it('keeps tenants when unknown hosts flood the cache', async () => {
      const resolve = vi.fn(({ host }: { host: string }) =>
        host === 'acme.example.com' ? 'acme' : null)
      const { lookup } = createTenantLookup({ resolve, cache: { maxEntries: 5 } })
      await lookup(address('acme.example.com'))
      for (let index = 0; index < 50; index++) {
        await lookup(address(`x${index}.example.com`))
      }
      resolve.mockClear()
      expect(await lookup(address('acme.example.com'))).toMatchObject({ id: 'acme' })
      expect(resolve).not.toHaveBeenCalled()
    })

    it('stays within maxEntries under a flood of unknown hosts', async () => {
      const resolve = vi.fn(() => null)
      const lookup = createTenantLookup({ resolve, cache: { maxEntries: 50 } })
      for (let i = 0; i < 1000; i++)
        await lookup.lookup(address(`random-${i}.evil.com`))
      expect(lookup.size).toBe(50)
      expect(resolve).toHaveBeenCalledTimes(1000)
    })

    it('stays within the default bound of 1000 hosts', async () => {
      const lookup = createTenantLookup(() => null)
      await Promise.all(Array.from({ length: 1500 }, (_, i) => lookup.lookup(address(`random-${i}.evil.com`))))
      expect(lookup.size).toBe(1000)
    })

    it('evicts the host used longest ago', async () => {
      const resolve = vi.fn(({ host }: { host: string }) => host)
      const { lookup } = createTenantLookup({ resolve, cache: { maxEntries: 2 } })
      await lookup(address('a.io'))
      await lookup(address('b.io'))
      await lookup(address('a.io')) // a.io is now the most recently used
      await lookup(address('c.io')) // evicts b.io
      expect(resolve).toHaveBeenCalledTimes(3)
      await lookup(address('a.io'))
      expect(resolve).toHaveBeenCalledTimes(3)
      await lookup(address('b.io'))
      expect(resolve).toHaveBeenCalledTimes(4)
    })

    it('drops expired hosts when they are read', async () => {
      const time = clock()
      const lookup = createTenantLookup({ resolve: () => 'acme', cache: { maxAge: 0.01 } }, time)
      await lookup.lookup(address('acme.io'))
      time.advance(10)
      const pending = lookup.lookup(address('acme.io'))
      expect(lookup.size).toBe(0)
      await pending
      expect(lookup.size).toBe(1)
    })

    it('can be turned off', async () => {
      const resolve = vi.fn(() => 'acme')
      const lookup = createTenantLookup({ resolve, cache: false })
      await lookup.lookup(address('acme.io'))
      await lookup.lookup(address('acme.io'))
      expect(resolve).toHaveBeenCalledTimes(2)
      expect(lookup.size).toBe(0)
    })

    it('does not keep hosts without a tenant when unknownMaxAge is 0', async () => {
      const resolve = vi.fn(() => null)
      const { lookup } = createTenantLookup({ resolve, cache: { unknownMaxAge: 0 } })
      await lookup(address('evil.com'))
      await lookup(address('evil.com'))
      expect(resolve).toHaveBeenCalledTimes(2)
    })
  })

  describe('invalidation', () => {
    it('drops a cached miss by address when a tenant is created', async () => {
      const rows = new Map([['globex.io', 'globex']])
      const resolve = vi.fn(({ host }: { host: string }) => rows.get(host) ?? null)
      const cache = createTenantLookup({ resolve })
      expect(await cache.lookup(address('globex.io'))).toMatchObject({ id: 'globex' })
      expect(await cache.lookup(address('acme.io'))).toBeNull()
      rows.set('acme.io', 'acme')
      await cache.invalidate({ id: 'acme' })
      expect(await cache.lookup(address('acme.io'))).toBeNull()
      await cache.invalidate({ host: 'acme.io' })
      expect(await cache.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      expect(await cache.lookup(address('globex.io'))).toMatchObject({ id: 'globex' })
      expect(resolve).toHaveBeenCalledTimes(3)
    })

    it('drops a host so the resolver is asked again', async () => {
      const resolve = vi.fn().mockReturnValueOnce('acme').mockReturnValueOnce(null)
      const lookup = createTenantLookup({ resolve })
      expect(await lookup.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      await lookup.invalidate({ host: 'ACME.io:443' })
      expect(await lookup.lookup(address('acme.io'))).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('drops every host of a tenant id', async () => {
      const resolve = vi.fn(({ host }: { host: string }) =>
        host === 'globex.io' ? { id: 'globex' } : host.startsWith('acme') ? { id: 'acme', public: {}, private: {} } : null)
      const lookup = createTenantLookup({ resolve })
      await lookup.lookup(address('acme.io'))
      await lookup.lookup(address('acme.example.com'))
      await lookup.lookup(address('globex.io'))
      await lookup.lookup(address('evil.com'))
      expect(lookup.size).toBe(4)
      await lookup.invalidate({ id: 'acme' })
      expect(lookup.size).toBe(2)
    })

    it('keeps a lookup that was running out of the cache, and new requests out of it', async () => {
      const first = deferred<string | null>()
      const resolve = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(null)
      const lookup = createTenantLookup({ resolve })
      const stale = lookup.lookup(address('acme.io'))
      await Promise.resolve()
      await lookup.invalidate({ id: 'acme' })
      // Asked after the invalidation: a call of its own, not the stale one.
      const fresh = lookup.lookup(address('acme.io'))
      first.resolve('acme')
      expect(await stale).toMatchObject({ id: 'acme' })
      expect(await fresh).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
      // The stale answer was not cached.
      expect(await lookup.lookup(address('acme.io'))).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it.each([
      ['invalidating its tenant', (lookup: ReturnType<typeof createTenantLookup>) => lookup.invalidate({ id: 'acme' })],
      ['invalidating its host', (lookup: ReturnType<typeof createTenantLookup>) => lookup.invalidate({ host: 'acme.io' })],
      ['clearing the cache', (lookup: ReturnType<typeof createTenantLookup>) => lookup.clear()],
    ])('does not cache an answer that was on its way when %s', async (_, invalidate) => {
      const first = deferred<string | null>()
      const resolve = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(null)
      const lookup = createTenantLookup({ resolve })
      const stale = lookup.lookup(address('acme.io'))
      await Promise.resolve()
      await invalidate(lookup)
      first.resolve('acme')
      expect(await stale).toMatchObject({ id: 'acme' })
      expect(lookup.size).toBe(0)
      // No request came in between, so the next one asks the resolver.
      expect(await lookup.lookup(address('acme.io'))).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('clears everything', async () => {
      const lookup = createTenantLookup({ resolve: ({ host }: { host: string }) => host === 'acme.io' ? 'acme' : null })
      await lookup.lookup(address('acme.io'))
      await lookup.lookup(address('evil.com'))
      await lookup.clear()
      expect(lookup.size).toBe(0)
    })

    it('rejects invalid targets without detaching or discarding pending answers', async () => {
      const gate = deferred<undefined>()
      const resolve = vi.fn(async ({ host }: { host: string }) => {
        await gate.promise
        return host === 'acme.io' ? 'acme' : 'globex'
      })
      const lookup = createTenantLookup({ resolve })
      const acme = lookup.lookup(address('acme.io'))
      const globex = lookup.lookup(address('globex.io'))

      for (const target of ['acme', null, {}, { id: '' }, { id: ' acme' }, { id: 'acme', host: 'globex.io' }])
        await expect(lookup.invalidate(target as never)).rejects.toThrow('[nuxt-tenancy] invalidateTenant() takes { id } or { host }.')
      await expect(lookup.invalidate({ host: 'example.com', path: 'acme' } as never)).rejects.toThrow(/Remove "path"/)
      await expect(lookup.invalidate({ host: 'not a host' })).rejects.toThrow(/not a host/)

      expect(lookup.lookup(address('acme.io'))).toBe(acme)
      gate.resolve(undefined)
      await Promise.all([acme, globex])
      expect(await lookup.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      expect(await lookup.lookup(address('globex.io'))).toMatchObject({ id: 'globex' })
      expect(resolve).toHaveBeenCalledTimes(2)
    })
  })

  describe('store', () => {
    function memoryStore() {
      const data = new Map<string, unknown>()
      return {
        data,
        getItem: vi.fn(async (key: string) => data.has(key) ? structuredClone(data.get(key)) : null),
        setItem: vi.fn(async (key: string, value: unknown) => void data.set(key, structuredClone(value))),
        removeItem: vi.fn(async (key: string) => void data.delete(key)),
        getKeys: vi.fn(async (base: string) => [...data.keys()].filter(key => key.startsWith(`${base}:`))),
      }
    }
    const flush = () => new Promise(resolve => setTimeout(resolve, 0))

    const key = (rest: string) => `nuxt-tenancy:${rest}`

    it('shares tenants between instances', async () => {
      const store = memoryStore()
      const resolve = vi.fn(() => ({ id: 'acme', public: { name: 'Acme' }, private: { plan: 'pro' } }))
      const one = createTenantLookup({ resolve, cache: { store } })
      const two = createTenantLookup({ resolve, cache: { store: () => store } })
      expect(await one.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      await flush()
      const tenant = await two.lookup(address('acme.io'))
      expect(tenant).toEqual({ id: 'acme', primary: { domain: 'acme.io' }, public: { name: 'Acme' }, private: { plan: 'pro' } })
      expect(Object.isFrozen(tenant)).toBe(true)
      expect(resolve).toHaveBeenCalledTimes(1)
      expect([...store.data.keys()]).toEqual([key('hosts:acme.io')])
    })

    it('shares tenant ids', async () => {
      const store = memoryStore()
      const resolve = vi.fn(() => 'acme')
      await createTenantLookup({ resolve, cache: { store } }).lookup(address('acme.io'))
      await flush()
      expect(await createTenantLookup({ resolve, cache: { store } }).lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      expect(resolve).toHaveBeenCalledTimes(1)
    })

    it('keeps hosts without a tenant out of the store', async () => {
      const store = memoryStore()
      const lookup = createTenantLookup({ resolve: () => null, cache: { store } })
      for (let index = 0; index < 20; index++)
        await lookup.lookup(address(`x${index}.evil.com`))
      await flush()
      expect(store.setItem).not.toHaveBeenCalled()
    })

    it('ignores expired entries and entries that do not match', async () => {
      const time = clock()
      const store = memoryStore()
      const entry = (id: string, tenant: unknown = null, started = 0, expires = 10_000) => ({ id, tenant, started, expires })
      // Names another tenant than its data.
      store.data.set(key('hosts:acme.io'), entry('acme', { id: 'globex', public: {}, private: {} }))
      // Expired.
      store.data.set(key('hosts:gone.io'), entry('gone', null, 0, 5))
      // Has no start, as written by another version.
      store.data.set(key('hosts:old.io'), { id: 'old', tenant: null, expires: 10_000 })
      // Its tenant was invalidated after its lookup started.
      store.data.set(key('hosts:moved.io'), entry('moved'))
      store.data.set(key('invalidated:tenants:moved'), { invalidated: 1, expires: 10_000 })
      // Data that is not a tenant.
      store.data.set(key('hosts:bad.io'), entry('bad', { id: 'bad', public: 'x' }))
      // Valid, also with an invalidation that has expired.
      store.data.set(key('hosts:ok.io'), entry('ok', { id: 'ok' }))
      store.data.set(key('invalidated:tenants:ok'), { invalidated: 1, expires: 5 })
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const resolve = vi.fn(() => null)
      const lookup = createTenantLookup({ resolve, cache: { store } }, time)
      time.advance(10)
      for (const host of ['acme.io', 'gone.io', 'old.io', 'moved.io', 'bad.io'])
        expect(await lookup.lookup(address(host))).toBeNull()
      expect(await lookup.lookup(address('ok.io'))).toMatchObject({ id: 'ok' })
      // Invalid data is logged, and the resolver asked instead.
      expect(resolve).toHaveBeenCalledTimes(5)
      expect(error).toHaveBeenCalledTimes(1)
      error.mockRestore()
    })

    it('checks stored IDs and destinations against the effective directory', async () => {
      const store = memoryStore()
      const directory = resolveOptions({ rootDomains: ['example.com'], tenants: ['acme'] }, true)
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        for (const tenant of [{ id: 'acme' }, { id: 'other', primary: { subdomain: 'acme' } }]) {
          store.data.set(key('hosts:shop.io'), { id: tenant.id, tenant, started: 0, expires: 10_000 })
          const resolve = vi.fn(() => 'globex')
          const lookup = createTenantLookup({ resolve, cache: { store } }, { directory, ...clock() })
          expect(await lookup.lookup(address('shop.io'))).toMatchObject({ id: 'globex' })
          expect(resolve).toHaveBeenCalledOnce()
          await flush()
        }
      }
      finally {
        error.mockRestore()
      }
    })

    it('keeps the data of each host of a tenant', async () => {
      const store = memoryStore()
      const resolve = vi.fn(({ host }: { host: string }) => ({ id: 'acme', site: { url: `https://${host}` } }))
      const one = createTenantLookup({ resolve, cache: { store } })
      await one.lookup(address('acme.com'))
      await flush()
      await one.lookup(address('acme.de'))
      await flush()
      const two = createTenantLookup({ resolve, cache: { store } })
      expect(await two.lookup(address('acme.com'))).toMatchObject({ site: { url: 'https://acme.com' } })
      expect(await two.lookup(address('acme.de'))).toMatchObject({ site: { url: 'https://acme.de' } })
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('encodes hosts and ids that are not safe keys', async () => {
      const store = memoryStore()
      const lookup = createTenantLookup({ resolve: () => 'Acme:1', cache: { store } })
      await lookup.lookup(address('[::1]'))
      await flush()
      await lookup.invalidate({ id: 'Acme:1' })
      expect([...store.data.keys()].sort()).toEqual([key('hosts:~5b3a3a315d'), key('invalidated:tenants:~41636d653a31')])
    })

    it('falls back to the resolver when the store fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const store = { getItem: vi.fn().mockRejectedValue(new Error('down')), setItem: vi.fn().mockRejectedValue(new Error('down')), removeItem: vi.fn() }
      const lookup = createTenantLookup({ resolve: () => 'acme', cache: { store } })
      expect(await lookup.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      await flush()
      expect(error).toHaveBeenCalledTimes(2)
      error.mockRestore()
    })

    // Instances that share a store, on one clock. Each lookup's resolver
    // waits for its own answer, so a test decides when it lands.
    function instances() {
      const store = memoryStore()
      const time = clock()
      time.advance(1_000)
      const create = (resolve: () => unknown) => createTenantLookup({ resolve: resolve as never, cache: { store } }, time)
      return { store, time, create }
    }

    it('drops a tenant from the store for every host', async () => {
      const { store, time, create } = instances()
      const resolve = vi.fn().mockReturnValue({ id: 'acme' })
      const one = create(resolve)
      await one.lookup(address('acme.io'))
      await one.lookup(address('acme.example.com'))
      await flush()
      time.advance(10)
      await one.invalidate({ id: 'acme' })
      resolve.mockReturnValue(null)
      const two = create(resolve)
      expect(await two.lookup(address('acme.io'))).toBeNull()
      expect(await two.lookup(address('acme.example.com'))).toBeNull()
      expect(store.data.get(key('invalidated:tenants:acme'))).toEqual({ invalidated: 1_010, expires: 61_010 })
    })

    it('invalidates a single host in the store', async () => {
      const { time, create } = instances()
      const one = create(() => 'acme')
      await one.lookup(address('acme.io'))
      await one.lookup(address('alias.io'))
      await flush()
      time.advance(10)
      await one.invalidate({ host: 'ACME.io' })
      const two = create(() => null)
      expect(await two.lookup(address('acme.io'))).toBeNull()
      expect(await two.lookup(address('alias.io'))).toMatchObject({ id: 'acme' })
    })

    it('makes lookups wait for an invalidation to reach the store', async () => {
      const { store, time, create } = instances()
      await create(() => 'acme').lookup(address('acme.io'))
      await flush()
      time.advance(10)
      const landed = deferred<undefined>()
      store.setItem.mockImplementationOnce(async (key: string, value: unknown) => {
        await landed.promise
        store.data.set(key, structuredClone(value))
      })
      const lookup = create(() => null)
      const invalidating = lookup.invalidate({ id: 'acme' })
      const found = lookup.lookup(address('acme.io'))
      await flush()
      landed.resolve(undefined)
      await invalidating
      expect(await found).toBeNull()
    })

    describe('answers that started before an invalidation elsewhere', () => {
      // One instance is still asking the resolver when another invalidates,
      // and its write lands in the store only after the invalidation.
      async function race(invalidate: (lookup: ReturnType<typeof createTenantLookup>) => Promise<void>) {
        const { store, time, create } = instances()
        const answer = deferred<string>()
        const slow = create(() => answer.promise)
        const stale = slow.lookup(address('acme.io'))
        await flush()
        time.advance(10)
        await invalidate(create(() => 'acme'))
        answer.resolve('acme')
        expect(await stale).toMatchObject({ id: 'acme' })
        await flush()
        expect(store.data.get(key('hosts:acme.io'))).toMatchObject({ id: 'acme', started: 1_000 })
        // The tenant changed: other instances ask the resolver again.
        const resolve = vi.fn(() => null)
        expect(await create(resolve).lookup(address('acme.io'))).toBeNull()
        expect(resolve).toHaveBeenCalledTimes(1)
        // Lookups that start after the invalidation are shared as before.
        time.advance(10)
        await create(() => 'acme').lookup(address('acme.io'))
        await flush()
        expect(await create(() => null).lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      }

      it('do not count after invalidating the tenant', () => race(lookup => lookup.invalidate({ id: 'acme' })))
      it('do not count after invalidating the host', () => race(lookup => lookup.invalidate({ host: 'acme.io' })))
      it('do not count after clearing the cache', () => race(lookup => lookup.clear()))
    })

    it('clears its own keys from the store and no other', async () => {
      const { store, time, create } = instances()
      store.data.set('sessions:abc', 'kept')
      store.data.set('hosts:acme.io', 'kept too')
      const lookup = create(() => 'acme')
      await lookup.lookup(address('acme.io'))
      await flush()
      time.advance(10)
      await lookup.clear()
      expect([...store.data.keys()].sort()).toEqual(['hosts:acme.io', key('invalidated:all'), 'sessions:abc'])
    })

    it('makes every entry stale in a store without getKeys', async () => {
      const { store, time } = instances()
      const { getKeys: _, ...plain } = store
      const create = (resolve: () => unknown) => createTenantLookup({ resolve: resolve as never, cache: { store: plain } }, time)
      await create(() => 'acme').lookup(address('acme.io'))
      await flush()
      time.advance(10)
      await create(() => 'acme').clear()
      expect(store.data.has(key('hosts:acme.io'))).toBe(true)
      expect(await create(() => null).lookup(address('acme.io'))).toBeNull()
    })

    it('clears its own keys from Nitro storage below a base', async () => {
      const storage = createStorage()
      await storage.setItem('other:hosts:acme.io', 'kept')
      await storage.setItem('hosts', 'kept too')
      const lookup = createTenantLookup({ resolve: () => 'acme', cache: { store: prefixStorage(storage, 'tenancy') } })
      await lookup.lookup(address('acme.io'))
      await flush()
      expect(await storage.getKeys('tenancy:nuxt-tenancy:hosts')).toEqual(['tenancy:nuxt-tenancy:hosts:acme.io'])
      await lookup.clear()
      expect((await storage.getKeys()).sort()).toEqual(['hosts', 'other:hosts:acme.io', 'tenancy:nuxt-tenancy:invalidated:all'])
    })

    it('is not used when the cache is off', async () => {
      const store = memoryStore()
      await createTenantLookup({ resolve: () => 'acme', cache: { store, maxAge: 0 } }).lookup(address('acme.io'))
      await flush()
      expect(store.getItem).not.toHaveBeenCalled()
      expect(store.setItem).not.toHaveBeenCalled()
    })

    it('rejects a store without the storage methods', () => {
      expect(() => createTenantLookup({ resolve: () => null, cache: { store: { getItem() {} } as never } })).toThrow(/cache.store/)
    })
  })
})

describe('the numbers of the cache', () => {
  const flush = () => new Promise(resolve => setTimeout(resolve, 0))

  it('starts empty, with the limits of the cache', () => {
    expect(createTenantLookup({ resolve: () => null, cache: { maxEntries: 5, maxAge: 300, unknownMaxAge: 2 } }).stats()).toEqual({
      entries: { hosts: 0, unknownHosts: 0 },
      maxEntries: 5,
      maxAge: 300,
      unknownMaxAge: 2,
      lookups: { memory: 0, shared: 0, store: 0, resolver: 0, failed: 0 },
    })
    expect(createTenantLookup(() => null).stats()).toMatchObject({ maxEntries: 1000, maxAge: 60, unknownMaxAge: 10 })
  })

  it('counts the answers it keeps, tenants apart from misses', async () => {
    const lookup = createTenantLookup(defineTenantResolver(({ host }) => host.startsWith('acme') ? 'acme' : null))
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('evil.com'))
    await lookup.lookup(address('other.com'))
    expect(lookup.stats().entries).toEqual({ hosts: 1, unknownHosts: 2 })
    expect(lookup.size).toBe(3)
  })

  it('counts each lookup by where its answer came from', async () => {
    const pending = deferred<TenantLookupResult>()
    const lookup = createTenantLookup(defineTenantResolver(({ host }) => host === 'slow.io' ? pending.promise : 'acme'))
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('acme.io'))
    const [first, second] = [lookup.lookup(address('slow.io')), lookup.lookup(address('slow.io'))]
    pending.resolve('slow')
    await Promise.all([first, second])
    expect(lookup.stats().lookups).toEqual({ memory: 2, shared: 1, store: 0, resolver: 2, failed: 0 })
  })

  it('counts an answer from the store and a call that failed', async () => {
    const data = new Map<string, unknown>()
    const store = {
      getItem: async (key: string) => data.get(key) ?? null,
      setItem: async (key: string, value: unknown) => void data.set(key, value),
      removeItem: async (key: string) => void data.delete(key),
    }
    const resolve = ({ host }: { host: string }) => {
      if (host === 'broken.io')
        throw new Error('database down')
      return 'acme'
    }
    await createTenantLookup({ resolve, cache: { store } }).lookup(address('acme.io'))
    await flush()
    const lookup = createTenantLookup({ resolve, cache: { store } })
    await lookup.lookup(address('acme.io'))
    await expect(lookup.lookup(address('broken.io'))).rejects.toThrow('database down')
    expect(lookup.stats().lookups).toEqual({ memory: 0, shared: 0, store: 1, resolver: 0, failed: 1 })
  })

  it('tells the caller where the answer came from', async () => {
    const pending = deferred<TenantLookupResult>()
    const lookup = createTenantLookup(defineTenantResolver(({ host }) => host === 'slow.io' ? pending.promise : 'acme'))
    const sources: string[] = []
    const report = (source: string) => void sources.push(source)
    await lookup.lookup(address('acme.io'), report)
    await lookup.lookup(address('acme.io'), report)
    const [first, second] = [lookup.lookup(address('slow.io'), report), lookup.lookup(address('slow.io'), report)]
    pending.resolve(null)
    await Promise.all([first, second])
    expect(sources).toEqual(['resolver', 'memory', 'shared', 'resolver'])
  })

  it('counts every lookup as a call with the cache off', async () => {
    const lookup = createTenantLookup({ resolve: () => 'acme', cache: false })
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('acme.io'))
    expect(lookup.stats()).toMatchObject({ maxEntries: 0, entries: { hosts: 0 }, lookups: { memory: 0, resolver: 2 } })
  })

  it('keeps the counts of the lookups when the cache is cleared, and hands out a copy', async () => {
    const lookup = createTenantLookup(() => 'acme')
    await lookup.lookup(address('acme.io'))
    const before = lookup.stats()
    before.lookups.resolver = 99
    before.entries.hosts = 99
    await lookup.clear()
    expect(lookup.stats()).toMatchObject({ entries: { hosts: 0 }, lookups: { resolver: 1 } })
  })
})
