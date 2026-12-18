import { describe, expect, it, vi } from 'vitest'
import { createTenantLookup, defineTenantResolver } from '../../src/runtime/server/lookup'
import type { TenantLookupResult, TenantResolverDefinition } from '../../src/runtime/server/lookup'
import { matchHost, resolveOptions, TenancyConfigError } from '../../src/runtime/shared'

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
    const cache = createTenantLookup({ resolve, cache: {} }, { directory })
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
    const lookup = createTenantLookup(defineTenantResolver({
      cache: {},
      resolve: ({ host }) => ({
        id: host, public: { shared }, private: { shared }, site: { name: host }, primary,
      }),
    }), { directory })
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
    const { lookup } = createTenantLookup({ resolve, cache: {} })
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

  it.each([[true], [null], [60], [new Date(0)], [[]]])('rejects the cache option %j', (cache) => {
    expect(() => createTenantLookup({ resolve: () => null, cache } as never)).toThrow(/must be an object or false/)
  })

  it.each([
    [{ maxAge: -1 }],
    [{ maxAge: Number.NaN }],
    [{ unknownMaxAge: Infinity }],
    [{ unknownMaxAge: '10' }],
  ])('rejects the cache options %j', (cache) => {
    expect(() => createTenantLookup({ resolve: () => null, cache } as TenantResolverDefinition)).toThrow(/must be a number of 0 or more/)
  })

  it('rejects the removed shared store without opening it', () => {
    const store = vi.fn()
    expect(() => createTenantLookup({ resolve: () => null, cache: { store } })).toThrow(/Remove "cache.store"/)
    expect(store).not.toHaveBeenCalled()
  })

  it.each([-1, 0, 0.1, '2', Number.MAX_SAFE_INTEGER + 1])('rejects maxPending %j with the correct minimum', (maxPending) => {
    expect(() => createTenantLookup({ resolve: () => null, cache: { maxPending } })).toThrow('"cache.maxPending" option must be a safe integer of at least 1')
  })

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('rejects maxEntries %j with the correct minimum', (maxEntries) => {
    expect(() => createTenantLookup({ resolve: () => null, cache: { maxEntries } })).toThrow('"cache.maxEntries" option must be a safe integer of at least 0')
  })

  it.each([undefined, false, { maxEntries: 0 }])('keeps simultaneous owners independent with cache %j', async (cache) => {
    const first = deferred<string>()
    const resolve = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce('globex').mockReturnValue(null)
    const lookup = createTenantLookup({ resolve, cache })
    const shop = address('shop.io')
    const old = lookup.lookup(shop)
    const current = lookup.lookup(shop)
    expect(current).not.toBe(old)
    first.resolve('acme')
    expect(await old).toMatchObject({ id: 'acme' })
    expect(await current).toMatchObject({ id: 'globex' })
    expect(await lookup.lookup(shop)).toBeNull()
    expect(await lookup.lookup(shop)).toBeNull()
    expect(lookup.stats()).toEqual({
      maxEntries: 0, maxAge: 0, unknownMaxAge: 0, maxPending: 0, pending: 0,
      entries: { hosts: 0, unknownHosts: 0 },
      lookups: { memory: 0, shared: 0, resolver: 4, failed: 0, rejected: 0 },
    })
  })

  describe('in-flight deduplication', () => {
    it('still shares and limits calls when both lifetimes are zero', async () => {
      const resolve = vi.fn().mockReturnValueOnce('acme').mockReturnValueOnce(null).mockReturnValue('globex')
      const cache = createTenantLookup({ resolve, cache: { maxAge: 0, unknownMaxAge: 0, maxPending: 1 } })
      const shop = address('shop.io')
      const first = cache.lookup(shop)
      expect(cache.lookup(shop)).toBe(first)
      await expect(cache.lookup(address('other.io'))).rejects.toThrow(/maxPending/)
      expect(await first).toMatchObject({ id: 'acme' })
      expect(await cache.lookup(shop)).toBeNull()
      expect(await cache.lookup(shop)).toMatchObject({ id: 'globex' })
      expect(cache.size).toBe(0)
    })

    it('calls the resolver once for concurrent requests to a host', async () => {
      const pending = deferred<string>()
      const resolve = vi.fn(() => pending.promise)
      const { lookup } = createTenantLookup({ resolve, cache: {} })
      const results = Promise.all(Array.from({ length: 10 }, () => lookup(address('acme.io'))))
      pending.resolve('acme')
      expect(await results).toEqual(Array.from({ length: 10 }, () => expect.objectContaining({ id: 'acme' })))
      expect(resolve).toHaveBeenCalledTimes(1)
    })

    it('calls the resolver once per host', async () => {
      const resolve = vi.fn(async ({ host }: { host: string }) => host)
      const { lookup } = createTenantLookup({ resolve, cache: {} })
      await Promise.all([lookup(address('a.io')), lookup(address('b.io')), lookup(address('a.io'))])
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('bounds active calls independently of entries, including detached work', async () => {
      const first = deferred<string>()
      const resolve = vi.fn().mockReturnValueOnce('globex').mockReturnValueOnce(first.promise).mockReturnValue('new')
      const cache = createTenantLookup({ resolve, cache: { maxPending: 1, maxEntries: 2 } })
      await cache.lookup(address('globex.io'))
      const acme = cache.lookup(address('acme.io'))
      expect(cache.lookup(address('acme.io'))).toBe(acme)
      expect(await cache.lookup(address('globex.io'))).toMatchObject({ id: 'globex' })
      await expect(cache.lookup(address('other.io'))).rejects.toThrow(/maxPending/)
      await cache.clear()
      await expect(cache.lookup(address('acme.io'))).rejects.toThrow(/maxPending/)
      expect(cache.stats()).toMatchObject({ pending: 1, lookups: { shared: 1, rejected: 2, failed: 0 } })
      first.reject(new Error('down'))
      await expect(acme).rejects.toThrow('down')
      expect(cache.stats()).toMatchObject({ pending: 0, lookups: { failed: 1 } })
      expect(await cache.lookup(address('acme.io'))).toMatchObject({ id: 'new' })
      expect(resolve).toHaveBeenCalledTimes(3)
    })

    it('shares a failure among concurrent requests and does not keep it', async () => {
      const resolve = vi.fn()
        .mockRejectedValueOnce(new Error('database down'))
        .mockResolvedValueOnce('acme')
      const lookup = createTenantLookup({ resolve, cache: {} })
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
    it('starts both lifetimes at resolution and never extends them on read', async () => {
      const time = clock()
      const gate = deferred<undefined>()
      const resolve = vi.fn(async ({ host }: { host: string }) => {
        await gate.promise
        return host === 'a.io' ? 'acme' : null
      })
      const { lookup } = createTenantLookup({ resolve, cache: { maxAge: 1, unknownMaxAge: 2 } }, time)
      const readBoth = () => Promise.all([lookup(address('a.io')), lookup(address('b.io'))])
      const pending = readBoth()
      await Promise.resolve()
      time.advance(5000)
      gate.resolve(undefined)
      await pending
      time.advance(999)
      await readBoth()
      expect(resolve).toHaveBeenCalledTimes(2)
      time.advance(1)
      await readBoth()
      expect(resolve).toHaveBeenCalledTimes(3)
      time.advance(1000)
      await readBoth()
      expect(resolve).toHaveBeenCalledTimes(5)
    })

    it('can cache misses alone', async () => {
      const resolve = vi.fn(({ host }: { host: string }) => host === 'a.io' ? 'acme' : null)
      const { lookup } = createTenantLookup({ resolve, cache: { maxAge: 0 } })
      for (const host of ['a.io', 'b.io', 'a.io', 'b.io'])
        await lookup(address(host))
      expect(resolve.mock.calls.map(([{ host }]) => host)).toEqual(['a.io', 'b.io', 'a.io'])
    })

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
      const { lookup } = createTenantLookup({ resolve, cache: {} }, time)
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
      const lookup = createTenantLookup({ resolve: () => null, cache: {} })
      for (let i = 0; i < 1500; i++)
        await lookup.lookup(address(`random-${i}.evil.com`))
      expect(lookup.size).toBe(1000)
    })

    it.each([true, false])('evicts the least recently used host (found: %s)', async (found) => {
      const resolve = vi.fn(({ host }: { host: string }) => found ? host : null)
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
    it('isolates pending and completed work on separate instances for the same host', async () => {
      const shop = address('shop.io')
      const first = deferred<string>()
      const resolve = vi.fn().mockReturnValueOnce(first.promise).mockReturnValue('globex')
      const one = createTenantLookup({ resolve, cache: {} })
      const two = createTenantLookup({ resolve, cache: {} })
      const pending = one.lookup(shop)
      const current = await two.lookup(shop)
      expect(current).toMatchObject({ id: 'globex' })
      first.resolve('acme')
      expect(await pending).toMatchObject({ id: 'acme' })
      await one.clear()
      expect(await two.lookup(shop)).toBe(current)
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('leaves a replacement pending if an invalidated call finishes first', async () => {
      const shop = address('shop.io')
      const first = deferred<string>()
      const second = deferred<string>()
      const resolve = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      const cache = createTenantLookup({ resolve, cache: {} })
      const stale = cache.lookup(shop)
      await cache.clear()
      const fresh = cache.lookup(shop)
      first.resolve('acme')
      await stale
      expect(cache.lookup(shop)).toBe(fresh)
      second.resolve('globex')
      expect(await fresh).toMatchObject({ id: 'globex' })
      expect(await cache.lookup(shop)).toBe(await fresh)
    })

    it('drops a cached miss by address when a tenant is created', async () => {
      const rows = new Map([['globex.io', 'globex']])
      const resolve = vi.fn(({ host }: { host: string }) => rows.get(host) ?? null)
      const cache = createTenantLookup({ resolve, cache: {} })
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
      const lookup = createTenantLookup({ resolve, cache: {} })
      expect(await lookup.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
      await lookup.invalidate({ host: 'ACME.io:443' })
      expect(await lookup.lookup(address('acme.io'))).toBeNull()
      expect(resolve).toHaveBeenCalledTimes(2)
    })

    it('drops every host of a tenant id', async () => {
      const resolve = vi.fn(({ host }: { host: string }) =>
        host === 'globex.io' ? { id: 'globex' } : host.startsWith('acme') ? { id: 'acme', public: {}, private: {} } : null)
      const lookup = createTenantLookup({ resolve, cache: {} })
      await lookup.lookup(address('acme.io'))
      await lookup.lookup(address('acme.example.com'))
      await lookup.lookup(address('globex.io'))
      await lookup.lookup(address('evil.com'))
      expect(lookup.size).toBe(4)
      await lookup.invalidate({ id: 'acme' })
      expect(lookup.size).toBe(2)
    })

    it.each(['acme', null])('ignores a late %j after reassignment without detaching another host', async (old) => {
      const first = deferred<string | null>()
      const other = deferred<string>()
      const resolve = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(other.promise).mockReturnValue('globex')
      const cache = createTenantLookup({ resolve, cache: {} })
      const shop = address('shop.io')
      const acme = address('acme.io')
      const stale = cache.lookup(shop)
      const unchanged = cache.lookup(acme)
      await cache.invalidate({ host: 'SHOP.io.:443' })
      expect(cache.lookup(acme)).toBe(unchanged)
      const fresh = await cache.lookup(shop)
      expect(fresh).toMatchObject({ id: 'globex' })
      first.resolve(old)
      other.resolve('acme')
      await stale
      expect(await cache.lookup(shop)).toBe(fresh)
      expect(await cache.lookup(acme)).toBe(await unchanged)
      expect(resolve).toHaveBeenCalledTimes(3)
    })

    it('keeps a lookup that was running out of the cache, and new requests out of it', async () => {
      const first = deferred<string | null>()
      const resolve = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(null)
      const lookup = createTenantLookup({ resolve, cache: {} })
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
      const lookup = createTenantLookup({ resolve, cache: {} })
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
      const lookup = createTenantLookup({ cache: {}, resolve: ({ host }: { host: string }) => host === 'acme.io' ? 'acme' : null })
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
      const lookup = createTenantLookup({ resolve, cache: {} })
      const acme = lookup.lookup(address('acme.io'))
      const globex = lookup.lookup(address('globex.io'))

      for (const target of ['acme', null, {}, { id: '' }, { id: ' acme' }, { id: 'acme', host: 'globex.io' }])
        await expect(lookup.invalidate(target as never)).rejects.toThrow('[nuxt-tenancy] invalidateTenantLookup() takes { id } or { host }.')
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
})

describe('the numbers of the cache', () => {
  it('starts empty, with the limits of the cache', () => {
    expect(createTenantLookup({ resolve: () => null, cache: { maxEntries: 5, maxAge: 300, unknownMaxAge: 2 } }).stats()).toEqual({
      entries: { hosts: 0, unknownHosts: 0 },
      pending: 0,
      maxPending: 1000,
      maxEntries: 5,
      maxAge: 300,
      unknownMaxAge: 2,
      lookups: { memory: 0, shared: 0, rejected: 0, resolver: 0, failed: 0 },
    })
    expect(createTenantLookup({ resolve: () => null, cache: {} }).stats()).toMatchObject({ maxEntries: 1000, maxAge: 60, unknownMaxAge: 10 })
  })

  it('counts the answers it keeps, tenants apart from misses', async () => {
    const lookup = createTenantLookup(defineTenantResolver({ cache: {}, resolve: ({ host }) => host.startsWith('acme') ? 'acme' : null }))
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('evil.com'))
    await lookup.lookup(address('other.com'))
    expect(lookup.stats().entries).toEqual({ hosts: 1, unknownHosts: 2 })
    expect(lookup.size).toBe(3)
  })

  it('counts each lookup by where its answer came from', async () => {
    const pending = deferred<TenantLookupResult>()
    const lookup = createTenantLookup(defineTenantResolver({ cache: {}, resolve: ({ host }) => host === 'slow.io' ? pending.promise : 'acme' }))
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('acme.io'))
    const [first, second] = [lookup.lookup(address('slow.io')), lookup.lookup(address('slow.io'))]
    pending.resolve('slow')
    await Promise.all([first, second])
    expect(lookup.stats().lookups).toEqual({ memory: 2, shared: 1, rejected: 0, resolver: 2, failed: 0 })
  })

  it('counts misses, shared failures and retries without exposing hosts', async () => {
    const resolve = vi.fn().mockReturnValueOnce(null).mockRejectedValueOnce(new Error('down')).mockResolvedValue('acme')
    const cache = createTenantLookup({ resolve, cache: {} })
    await cache.lookup(address('unknown.io'))
    await cache.lookup(address('unknown.io'))
    const both = Promise.all([cache.lookup(address('acme.io')), cache.lookup(address('acme.io'))])
    await expect(both).rejects.toThrow('down')
    expect(await cache.lookup(address('acme.io'))).toMatchObject({ id: 'acme' })
    expect(cache.stats().lookups).toEqual({ memory: 1, shared: 1, rejected: 0, resolver: 2, failed: 1 })
    expect(JSON.stringify(cache.stats())).not.toContain('.io')
  })

  it('tells the caller where the answer came from', async () => {
    const pending = deferred<TenantLookupResult>()
    const lookup = createTenantLookup(defineTenantResolver({ cache: {}, resolve: ({ host }) => host === 'slow.io' ? pending.promise : 'acme' }))
    const sources: string[] = []
    const report = (source: string) => void sources.push(source)
    await lookup.lookup(address('acme.io'), report)
    await lookup.lookup(address('acme.io'), report)
    const [first, second] = [lookup.lookup(address('slow.io'), report), lookup.lookup(address('slow.io'), report)]
    pending.resolve(null)
    await Promise.all([first, second])
    expect(sources).toEqual(['resolver', 'memory', 'resolver', 'shared'])
  })

  it('counts every lookup as a call with the cache off', async () => {
    const lookup = createTenantLookup({ resolve: () => 'acme', cache: false })
    await lookup.lookup(address('acme.io'))
    await lookup.lookup(address('acme.io'))
    expect(lookup.stats()).toMatchObject({ maxEntries: 0, entries: { hosts: 0 }, lookups: { memory: 0, resolver: 2 } })
  })

  it('keeps the counts of the lookups when the cache is cleared, and hands out a copy', async () => {
    const lookup = createTenantLookup({ resolve: () => 'acme', cache: {} })
    await lookup.lookup(address('acme.io'))
    const before = lookup.stats()
    before.lookups.resolver = 99
    before.entries.hosts = 99
    await lookup.clear()
    expect(lookup.stats()).toMatchObject({ entries: { hosts: 0 }, lookups: { resolver: 1 } })
  })
})

describe('fresh verification reads', () => {
  it('keeps a fresh answer private while an ordinary lookup fills the same host', async () => {
    const host = address('shop.example.com')
    const held = deferred<string>()
    const resolve = vi.fn().mockReturnValueOnce(held.promise).mockResolvedValue('globex')
    const cache = createTenantLookup({ resolve, cache: {} })
    const fresh = cache.fresh(host)
    const ordinary = cache.lookup(host)
    await Promise.resolve()
    expect(resolve).toHaveBeenCalledTimes(2)
    expect((await ordinary)?.id).toBe('globex')
    held.resolve('acme')
    expect((await fresh)?.id).toBe('acme')
    expect((await cache.lookup(host))?.id).toBe('globex')
    expect(resolve).toHaveBeenCalledTimes(2)
  })

  it('shares the limit and counters without consuming or publishing ordinary answers', async () => {
    const host = address('shop.example.com')
    const held = deferred<string>()
    const resolve = vi.fn().mockResolvedValueOnce('acme').mockReturnValueOnce(held.promise).mockResolvedValue('globex')
    const cache = createTenantLookup({ resolve, cache: { maxPending: 1 } })
    expect((await cache.lookup(host))?.id).toBe('acme')
    const reading = cache.fresh(host)
    expect((await cache.lookup(host))?.id).toBe('acme')
    await expect(cache.fresh(host)).rejects.toThrow('maxPending')
    held.resolve('globex')
    expect((await reading)?.id).toBe('globex')
    expect((await cache.lookup(host))?.id).toBe('acme')
    await cache.clear()
    expect((await cache.fresh(host))?.id).toBe('globex')
    expect(cache.stats()).toMatchObject({
      pending: 0, entries: { hosts: 0 }, lookups: { resolver: 3, rejected: 1, memory: 2, shared: 0 },
    })
  })
})
