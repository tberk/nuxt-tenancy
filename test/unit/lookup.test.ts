import { describe, expect, it, vi } from 'vitest'
import { createTenantLookup, defineTenantResolver } from '../../src/runtime/server/lookup'
import type { TenantLookupResult, TenantResolverDefinition } from '../../src/runtime/server/lookup'
import { TenancyConfigError } from '../../src/runtime/shared'
import { createStorage, prefixStorage } from 'unstorage'

const event = {} as never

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

describe('createTenantLookup', () => {
  it('returns the tenant id the resolver found', async () => {
    const { lookup } = createTenantLookup(defineTenantResolver(host => host === 'acme.io' ? 'acme' : null))
    expect(await lookup('acme.io', event)).toBe('acme')
    expect(await lookup('evil.com', event)).toBeNull()
  })

  it('passes the host, the event and where the host sits under the root domains', async () => {
    const resolve = vi.fn(() => null)
    const own = { context: {} } as never
    const match = { rootDomain: 'example.com', subdomain: 'acme', path: null }
    await createTenantLookup({ resolve }).lookup('acme.example.com', own, match)
    expect(resolve).toHaveBeenCalledWith('acme.example.com', own, match)
  })

  it('passes no match when none is given', async () => {
    const resolve = vi.fn(() => null)
    await createTenantLookup({ resolve }).lookup('acme.io', event)
    expect(resolve).toHaveBeenCalledWith('acme.io', event, { rootDomain: null, subdomain: null, path: null })
  })

  it('returns a frozen copy of a tenant with data', async () => {
    const row = { id: 'acme', public: { name: 'Acme', theme: { color: 'red' } }, private: { plan: 'pro' } }
    const { lookup } = createTenantLookup(() => row)
    const tenant = await lookup('acme.io', event)
    expect(tenant).toEqual(row)
    expect(tenant).not.toBe(row)
    expect(Object.isFrozen(tenant)).toBe(true)
    expect(Object.isFrozen((tenant as typeof row).public.theme)).toBe(true)
    expect(Object.isFrozen((tenant as typeof row).private)).toBe(true)
    expect(Object.isFrozen(row.private)).toBe(false)
    expect(Object.isFrozen(row)).toBe(false)
  })

  it('fills omitted public and private data', async () => {
    const { lookup } = createTenantLookup(() => ({ id: 'acme' }))
    expect(await lookup('acme.io', event)).toEqual({ id: 'acme', public: {}, private: {} })
  })

  it('ignores undefined address fields and keeps a lookup primary', async () => {
    const primary = { domain: 'acme.io' }
    const { lookup } = createTenantLookup(() => ({ id: 'acme', addresses: undefined, primary }))
    expect(await lookup('acme.io', event)).toStrictEqual({ id: 'acme', public: {}, private: {}, primary })
  })

  it('directs a resolver with static addresses to the primary field', async () => {
    const { lookup } = createTenantLookup(() => ({ id: 'acme', addresses: [{ domain: 'acme.io' }] } as never))
    await expect(lookup('acme.io', event)).rejects.toThrow(/The tenant resolver returned tenant "acme" with an "addresses" field.*"primary"/)
  })

  it.each([
    ['an implicit miss', undefined],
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
    await expect(lookup('acme.io', event)).rejects.toThrow(TypeError)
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
      const results = Promise.all(Array.from({ length: 10 }, () => lookup('acme.io', event)))
      pending.resolve('acme')
      expect(await results).toEqual(Array.from({ length: 10 }, () => 'acme'))
      expect(resolve).toHaveBeenCalledTimes(1)
    })

    it('calls the resolver once per host', async () => {
      const resolve = vi.fn(async (host: string) => host)
      const { lookup } = createTenantLookup({ resolve, cache: false })
      await Promise.all([lookup('a.io', event), lookup('b.io', event), lookup('a.io', event)])
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('shares a failure among concurrent requests and does not keep it', async () => {
      const resolve = vi.fn()
        .mockRejectedValueOnce(new Error('database down'))
        .mockResolvedValueOnce('acme')
      const lookup = createTenantLookup({ resolve })
      const results = await Promise.allSettled([lookup.lookup('acme.io', event), lookup.lookup('acme.io', event)])
      expect(results.map(result => result.status)).toEqual(['rejected', 'rejected'])
      expect(resolve).toHaveBeenCalledTimes(1)
      expect(lookup.size).toBe(0)
      expect(await lookup.lookup('acme.io', event)).toBe('acme')
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('turns a resolver that throws synchronously into a rejection', async () => {
      const { lookup } = createTenantLookup(() => {
        throw new Error('boom')
      })
      await expect(lookup('acme.io', event)).rejects.toThrow('boom')
    })
  })

  describe('cache', () => {
    it('keeps a tenant for maxAge', async () => {
      const time = clock()
      const resolve = vi.fn(() => 'acme')
      const { lookup } = createTenantLookup({ resolve, cache: { maxAge: 1 } }, time)
      await lookup('acme.io', event)
      time.advance(999)
      await lookup('acme.io', event)
      expect(resolve).toHaveBeenCalledTimes(1)
      time.advance(1)
      await lookup('acme.io', event)
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('keeps a host without a tenant for the shorter unknownMaxAge', async () => {
      const time = clock()
      const resolve = vi.fn(() => null)
      const { lookup } = createTenantLookup({ resolve, cache: { maxAge: 60, unknownMaxAge: 0.1 } }, time)
      await lookup('evil.com', event)
      time.advance(99)
      await lookup('evil.com', event)
      expect(resolve).toHaveBeenCalledTimes(1)
      time.advance(1)
      await lookup('evil.com', event)
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('uses defaults of 60 seconds for tenants and 10 seconds for unknown hosts', async () => {
      const time = clock()
      const resolve = vi.fn((host: string) => host === 'acme.io' ? 'acme' : null)
      const { lookup } = createTenantLookup({ resolve }, time)
      await Promise.all([lookup('acme.io', event), lookup('evil.com', event)])
      time.advance(10_000)
      await Promise.all([lookup('acme.io', event), lookup('evil.com', event)])
      expect(resolve.mock.calls.map(([host]) => host)).toEqual(['acme.io', 'evil.com', 'evil.com'])
      time.advance(50_000)
      await lookup('acme.io', event)
      expect(resolve).toHaveBeenCalledTimes(4)
    })

    it('keeps tenants when unknown hosts and paths flood the cache', async () => {
      const resolve = vi.fn((host: string, _event: unknown, match: { path: string | null }) =>
        host === 'acme.example.com' || match.path === 'acme' ? 'acme' : null)
      const { lookup } = createTenantLookup({ resolve, cache: { maxEntries: 5 } })
      const path = (segment: string) => ({ rootDomain: 'example.com', subdomain: null, path: segment })
      await lookup('acme.example.com', event)
      await lookup('example.com', event, path('acme'))
      for (let index = 0; index < 50; index++) {
        await lookup(`x${index}.example.com`, event)
        await lookup('example.com', event, path(`x${index}`))
      }
      resolve.mockClear()
      expect(await lookup('acme.example.com', event)).toBe('acme')
      expect(await lookup('example.com', event, path('acme'))).toBe('acme')
      expect(resolve).not.toHaveBeenCalled()
    })

    it('stays within maxEntries under a flood of unknown hosts', async () => {
      const resolve = vi.fn(() => null)
      const lookup = createTenantLookup({ resolve, cache: { maxEntries: 50 } })
      for (let i = 0; i < 1000; i++)
        await lookup.lookup(`random-${i}.evil.com`, event)
      expect(lookup.size).toBe(50)
      expect(resolve).toHaveBeenCalledTimes(1000)
    })

    it('stays within the default bound of 1000 hosts', async () => {
      const lookup = createTenantLookup(() => null)
      await Promise.all(Array.from({ length: 1500 }, (_, i) => lookup.lookup(`random-${i}.evil.com`, event)))
      expect(lookup.size).toBe(1000)
    })

    it('evicts the host used longest ago', async () => {
      const resolve = vi.fn((host: string) => host)
      const { lookup } = createTenantLookup({ resolve, cache: { maxEntries: 2 } })
      await lookup('a.io', event)
      await lookup('b.io', event)
      await lookup('a.io', event) // a.io is now the most recently used
      await lookup('c.io', event) // evicts b.io
      expect(resolve).toHaveBeenCalledTimes(3)
      await lookup('a.io', event)
      expect(resolve).toHaveBeenCalledTimes(3)
      await lookup('b.io', event)
      expect(resolve).toHaveBeenCalledTimes(4)
    })

    it('drops expired hosts when they are read', async () => {
      const time = clock()
      const lookup = createTenantLookup({ resolve: () => 'acme', cache: { maxAge: 0.01 } }, time)
      await lookup.lookup('acme.io', event)
      time.advance(10)
      const pending = lookup.lookup('acme.io', event)
      expect(lookup.size).toBe(0)
      await pending
      expect(lookup.size).toBe(1)
    })

    it('can be turned off', async () => {
      const resolve = vi.fn(() => 'acme')
      const lookup = createTenantLookup({ resolve, cache: false })
      await lookup.lookup('acme.io', event)
      await lookup.lookup('acme.io', event)
      expect(resolve).toHaveBeenCalledTimes(2)
      expect(lookup.size).toBe(0)
    })

    it('does not keep hosts without a tenant when unknownMaxAge is 0', async () => {
      const resolve = vi.fn(() => null)
      const { lookup } = createTenantLookup({ resolve, cache: { unknownMaxAge: 0 } })
      await lookup('evil.com', event)
      await lookup('evil.com', event)
      expect(resolve).toHaveBeenCalledTimes(2)
    })
  })

  describe('invalidation', () => {
    const path = (segment: string) => ({ rootDomain: 'example.com', subdomain: null, path: segment })

    it('drops a cached miss by address when a tenant is created', async () => {
      const rows = new Map([['globex.io', 'globex']])
      const resolve = vi.fn((host: string) => rows.get(host) ?? null)
      const cache = createTenantLookup({ resolve })
      expect(await cache.lookup('globex.io', event)).toBe('globex')
      expect(await cache.lookup('acme.io', event)).toBeNull()
      rows.set('acme.io', 'acme')
      await cache.invalidate({ id: 'acme' })
      expect(await cache.lookup('acme.io', event)).toBeNull()
      await cache.invalidate({ host: 'acme.io' })
      expect(await cache.lookup('acme.io', event)).toBe('acme')
      expect(await cache.lookup('globex.io', event)).toBe('globex')
      expect(resolve).toHaveBeenCalledTimes(3)
    })

    it('drops a host so the resolver is asked again', async () => {
      const resolve = vi.fn().mockReturnValueOnce('acme').mockReturnValueOnce(null)
      const lookup = createTenantLookup({ resolve })
      expect(await lookup.lookup('acme.io', event)).toBe('acme')
      await lookup.invalidate({ host: 'ACME.io:443' })
      expect(await lookup.lookup('acme.io', event)).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('drops a host with the paths on it, or one path', async () => {
      const resolve = vi.fn((host: string, _event: unknown, match: { path: string | null }) => match.path ?? host)
      const lookup = createTenantLookup({ resolve })
      await lookup.lookup('example.com', event, path('acme'))
      await lookup.lookup('example.com', event, path('globex'))
      await lookup.lookup('acme.io', event)
      await lookup.invalidate({ host: 'Example.com', path: 'Acme' })
      expect(lookup.size).toBe(2)
      await lookup.invalidate({ host: 'example.com' })
      expect(lookup.size).toBe(1)
    })

    it('drops every host and path of a tenant id', async () => {
      const resolve = vi.fn((host: string, _event: unknown, match: { path: string | null }) =>
        host === 'globex.io' ? { id: 'globex' } : match.path === 'acme' || host.startsWith('acme') ? { id: 'acme', public: {}, private: {} } : null)
      const lookup = createTenantLookup({ resolve })
      await lookup.lookup('acme.io', event)
      await lookup.lookup('acme.example.com', event)
      await lookup.lookup('example.com', event, path('acme'))
      await lookup.lookup('globex.io', event)
      await lookup.lookup('evil.com', event)
      expect(lookup.size).toBe(5)
      await lookup.invalidate({ id: 'acme' })
      expect(lookup.size).toBe(2)
    })

    it('keeps a lookup that was running out of the cache, and new requests out of it', async () => {
      const first = deferred<string | null>()
      const resolve = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(null)
      const lookup = createTenantLookup({ resolve })
      const stale = lookup.lookup('acme.io', event)
      await Promise.resolve()
      await lookup.invalidate({ id: 'acme' })
      // Asked after the invalidation: a call of its own, not the stale one.
      const fresh = lookup.lookup('acme.io', event)
      first.resolve('acme')
      expect(await stale).toBe('acme')
      expect(await fresh).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
      // The stale answer was not cached.
      expect(await lookup.lookup('acme.io', event)).toBeNull()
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
      const stale = lookup.lookup('acme.io', event)
      await Promise.resolve()
      await invalidate(lookup)
      first.resolve('acme')
      expect(await stale).toBe('acme')
      expect(lookup.size).toBe(0)
      // No request came in between, so the next one asks the resolver.
      expect(await lookup.lookup('acme.io', event)).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('clears everything', async () => {
      const lookup = createTenantLookup({ resolve: (host: string) => host === 'acme.io' ? 'acme' : null })
      await lookup.lookup('acme.io', event)
      await lookup.lookup('evil.com', event)
      await lookup.clear()
      expect(lookup.size).toBe(0)
    })

    it('rejects a target that is neither an id nor a host', async () => {
      const lookup = createTenantLookup({ resolve: () => null })
      await expect(lookup.invalidate({} as never)).rejects.toThrow(TypeError)
      await expect(lookup.invalidate({ host: 'not a host' })).rejects.toThrow(TypeError)
      await expect(lookup.invalidate({ host: 'example.com', path: 'acme/pricing' })).rejects.toThrow(TypeError)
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
      expect(await one.lookup('acme.io', event)).toMatchObject({ id: 'acme' })
      await flush()
      const tenant = await two.lookup('acme.io', event)
      expect(tenant).toEqual({ id: 'acme', public: { name: 'Acme' }, private: { plan: 'pro' } })
      expect(Object.isFrozen(tenant)).toBe(true)
      expect(resolve).toHaveBeenCalledTimes(1)
      expect([...store.data.keys()]).toEqual([key('hosts:acme.io')])
    })

    it('shares tenant ids', async () => {
      const store = memoryStore()
      const resolve = vi.fn(() => 'acme')
      await createTenantLookup({ resolve, cache: { store } }).lookup('acme.io', event)
      await flush()
      expect(await createTenantLookup({ resolve, cache: { store } }).lookup('acme.io', event)).toBe('acme')
      expect(resolve).toHaveBeenCalledTimes(1)
    })

    it('keeps hosts without a tenant out of the store', async () => {
      const store = memoryStore()
      const lookup = createTenantLookup({ resolve: () => null, cache: { store } })
      for (let index = 0; index < 20; index++)
        await lookup.lookup(`x${index}.evil.com`, event)
      await flush()
      expect(store.setItem).not.toHaveBeenCalled()
    })

    it('keeps paths apart from hosts in the store', async () => {
      const store = memoryStore()
      await createTenantLookup({ resolve: () => 'acme', cache: { store } }).lookup('example.com', event, { rootDomain: 'example.com', subdomain: null, path: 'acme' })
      await flush()
      expect([...store.data.keys()]).toEqual([key('paths:example.com:acme')])
      const other = createTenantLookup({ resolve: () => null, cache: { store } })
      expect(await other.lookup('example.com', event)).toBeNull()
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
      store.data.set(key('hosts:ok.io'), entry('ok'))
      store.data.set(key('invalidated:tenants:ok'), { invalidated: 1, expires: 5 })
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const resolve = vi.fn(() => null)
      const lookup = createTenantLookup({ resolve, cache: { store } }, time)
      time.advance(10)
      for (const host of ['acme.io', 'gone.io', 'old.io', 'moved.io', 'bad.io'])
        expect(await lookup.lookup(host, event)).toBeNull()
      expect(await lookup.lookup('ok.io', event)).toBe('ok')
      // Invalid data is logged, and the resolver asked instead.
      expect(resolve).toHaveBeenCalledTimes(5)
      expect(error).toHaveBeenCalledTimes(1)
      error.mockRestore()
    })

    it('keeps the data of each host of a tenant', async () => {
      const store = memoryStore()
      const resolve = vi.fn((host: string) => ({ id: 'acme', site: { url: `https://${host}` } }))
      const one = createTenantLookup({ resolve, cache: { store } })
      await one.lookup('acme.com', event)
      await flush()
      await one.lookup('acme.de', event)
      await flush()
      const two = createTenantLookup({ resolve, cache: { store } })
      expect(await two.lookup('acme.com', event)).toMatchObject({ site: { url: 'https://acme.com' } })
      expect(await two.lookup('acme.de', event)).toMatchObject({ site: { url: 'https://acme.de' } })
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('encodes hosts and ids that are not safe keys', async () => {
      const store = memoryStore()
      const lookup = createTenantLookup({ resolve: () => 'Acme:1', cache: { store } })
      await lookup.lookup('[::1]', event)
      await flush()
      await lookup.invalidate({ id: 'Acme:1' })
      expect([...store.data.keys()].sort()).toEqual([key('hosts:~5b3a3a315d'), key('invalidated:tenants:~41636d653a31')])
    })

    it('falls back to the resolver when the store fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const store = { getItem: vi.fn().mockRejectedValue(new Error('down')), setItem: vi.fn().mockRejectedValue(new Error('down')), removeItem: vi.fn() }
      const lookup = createTenantLookup({ resolve: () => 'acme', cache: { store } })
      expect(await lookup.lookup('acme.io', event)).toBe('acme')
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
      const create = (resolve: (host: string, event: unknown, match: HostMatchLike) => unknown) => createTenantLookup({ resolve: resolve as never, cache: { store } }, time)
      return { store, time, create }
    }
    type HostMatchLike = { path: string | null }

    it('drops a tenant from the store for every host', async () => {
      const { store, time, create } = instances()
      const resolve = vi.fn().mockReturnValue({ id: 'acme' })
      const one = create(resolve)
      await one.lookup('acme.io', event)
      await one.lookup('acme.example.com', event)
      await flush()
      time.advance(10)
      await one.invalidate({ id: 'acme' })
      resolve.mockReturnValue(null)
      const two = create(resolve)
      expect(await two.lookup('acme.io', event)).toBeNull()
      expect(await two.lookup('acme.example.com', event)).toBeNull()
      expect(store.data.get(key('invalidated:tenants:acme'))).toEqual({ invalidated: 1_010, expires: 61_010 })
    })

    it('drops a host and the paths on it from the store, or one path', async () => {
      const { time, create } = instances()
      const path = (segment: string) => ({ rootDomain: 'example.com', subdomain: null, path: segment })
      const one = create((host, _event, match) => match.path ?? host)
      await one.lookup('example.com', event, path('acme'))
      await one.lookup('example.com', event, path('globex'))
      await flush()
      time.advance(10)
      await one.invalidate({ host: 'example.com', path: 'Acme' })
      const two = create(() => null)
      expect(await two.lookup('example.com', event, path('acme'))).toBeNull()
      expect(await two.lookup('example.com', event, path('globex'))).toBe('globex')
      await one.invalidate({ host: 'example.com' })
      expect(await create(() => null).lookup('example.com', event, path('globex'))).toBeNull()
    })

    it('makes lookups wait for an invalidation to reach the store', async () => {
      const { store, time, create } = instances()
      await create(() => 'acme').lookup('acme.io', event)
      await flush()
      time.advance(10)
      const landed = deferred<undefined>()
      store.setItem.mockImplementationOnce(async (key: string, value: unknown) => {
        await landed.promise
        store.data.set(key, structuredClone(value))
      })
      const lookup = create(() => null)
      const invalidating = lookup.invalidate({ id: 'acme' })
      const found = lookup.lookup('acme.io', event)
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
        const stale = slow.lookup('acme.io', event)
        await flush()
        time.advance(10)
        await invalidate(create(() => 'acme'))
        answer.resolve('acme')
        expect(await stale).toBe('acme')
        await flush()
        expect(store.data.get(key('hosts:acme.io'))).toMatchObject({ id: 'acme', started: 1_000 })
        // The tenant changed: other instances ask the resolver again.
        const resolve = vi.fn(() => null)
        expect(await create(resolve).lookup('acme.io', event)).toBeNull()
        expect(resolve).toHaveBeenCalledTimes(1)
        // Lookups that start after the invalidation are shared as before.
        time.advance(10)
        await create(() => 'acme').lookup('acme.io', event)
        await flush()
        expect(await create(() => null).lookup('acme.io', event)).toBe('acme')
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
      await lookup.lookup('acme.io', event)
      await flush()
      time.advance(10)
      await lookup.clear()
      expect([...store.data.keys()].sort()).toEqual(['hosts:acme.io', key('invalidated:all'), 'sessions:abc'])
    })

    it('makes every entry stale in a store without getKeys', async () => {
      const { store, time } = instances()
      const { getKeys: _, ...plain } = store
      const create = (resolve: () => unknown) => createTenantLookup({ resolve: resolve as never, cache: { store: plain } }, time)
      await create(() => 'acme').lookup('acme.io', event)
      await flush()
      time.advance(10)
      await create(() => 'acme').clear()
      expect(store.data.has(key('hosts:acme.io'))).toBe(true)
      expect(await create(() => null).lookup('acme.io', event)).toBeNull()
    })

    it('clears its own keys from Nitro storage below a base', async () => {
      const storage = createStorage()
      await storage.setItem('other:hosts:acme.io', 'kept')
      await storage.setItem('hosts', 'kept too')
      const lookup = createTenantLookup({ resolve: () => 'acme', cache: { store: prefixStorage(storage, 'tenancy') } })
      await lookup.lookup('acme.io', event)
      await flush()
      expect(await storage.getKeys('tenancy:nuxt-tenancy:hosts')).toEqual(['tenancy:nuxt-tenancy:hosts:acme.io'])
      await lookup.clear()
      expect((await storage.getKeys()).sort()).toEqual(['hosts', 'other:hosts:acme.io', 'tenancy:nuxt-tenancy:invalidated:all'])
    })

    it('is not used when the cache is off', async () => {
      const store = memoryStore()
      await createTenantLookup({ resolve: () => 'acme', cache: { store, maxAge: 0 } }).lookup('acme.io', event)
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
      entries: { hosts: 0, unknownHosts: 0, paths: 0, unknownPaths: 0 },
      maxEntries: 5,
      maxAge: 300,
      unknownMaxAge: 2,
      lookups: { memory: 0, shared: 0, store: 0, resolver: 0, failed: 0 },
    })
    expect(createTenantLookup(() => null).stats()).toMatchObject({ maxEntries: 1000, maxAge: 60, unknownMaxAge: 10 })
  })

  it('counts the answers it keeps, hosts apart from paths and tenants apart from misses', async () => {
    const lookup = createTenantLookup(defineTenantResolver((host, _event, { path }) => (path ?? host).startsWith('acme') ? 'acme' : null))
    await lookup.lookup('acme.io', event)
    await lookup.lookup('evil.com', event)
    await lookup.lookup('other.com', event)
    await lookup.lookup('example.com', event, { rootDomain: 'example.com', subdomain: null, path: 'acme' })
    await lookup.lookup('example.com', event, { rootDomain: 'example.com', subdomain: null, path: 'nope' })
    expect(lookup.stats().entries).toEqual({ hosts: 1, unknownHosts: 2, paths: 1, unknownPaths: 1 })
    expect(lookup.size).toBe(5)
  })

  it('counts each lookup by where its answer came from', async () => {
    const pending = deferred<TenantLookupResult>()
    const lookup = createTenantLookup(defineTenantResolver(host => host === 'slow.io' ? pending.promise : 'acme'))
    await lookup.lookup('acme.io', event)
    await lookup.lookup('acme.io', event)
    await lookup.lookup('acme.io', event)
    const [first, second] = [lookup.lookup('slow.io', event), lookup.lookup('slow.io', event)]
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
    const resolve = (host: string) => {
      if (host === 'broken.io')
        throw new Error('database down')
      return 'acme'
    }
    await createTenantLookup({ resolve, cache: { store } }).lookup('acme.io', event)
    await flush()
    const lookup = createTenantLookup({ resolve, cache: { store } })
    await lookup.lookup('acme.io', event)
    await expect(lookup.lookup('broken.io', event)).rejects.toThrow('database down')
    expect(lookup.stats().lookups).toEqual({ memory: 0, shared: 0, store: 1, resolver: 0, failed: 1 })
  })

  it('tells the caller where the answer came from', async () => {
    const pending = deferred<TenantLookupResult>()
    const lookup = createTenantLookup(defineTenantResolver(host => host === 'slow.io' ? pending.promise : 'acme'))
    const sources: string[] = []
    const report = (source: string) => void sources.push(source)
    await lookup.lookup('acme.io', event, undefined, report)
    await lookup.lookup('acme.io', event, undefined, report)
    const [first, second] = [lookup.lookup('slow.io', event, undefined, report), lookup.lookup('slow.io', event, undefined, report)]
    pending.resolve(null)
    await Promise.all([first, second])
    expect(sources).toEqual(['resolver', 'memory', 'shared', 'resolver'])
  })

  it('counts every lookup as a call with the cache off', async () => {
    const lookup = createTenantLookup({ resolve: () => 'acme', cache: false })
    await lookup.lookup('acme.io', event)
    await lookup.lookup('acme.io', event)
    expect(lookup.stats()).toMatchObject({ maxEntries: 0, entries: { hosts: 0 }, lookups: { memory: 0, resolver: 2 } })
  })

  it('keeps the counts of the lookups when the cache is cleared, and hands out a copy', async () => {
    const lookup = createTenantLookup(() => 'acme')
    await lookup.lookup('acme.io', event)
    const before = lookup.stats()
    before.lookups.resolver = 99
    before.entries.hosts = 99
    await lookup.clear()
    expect(lookup.stats()).toMatchObject({ entries: { hosts: 0 }, lookups: { resolver: 1 } })
  })
})
