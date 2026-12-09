import { describe, expect, it, vi } from 'vitest'
import { createTenantLookup, defineTenantResolver } from '../../src/runtime/server/lookup'
import type { TenantLookupResult, TenantResolverDefinition } from '../../src/runtime/server/lookup'
import { TenancyConfigError } from '../../src/runtime/shared'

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
    const row = { id: 'acme', public: { name: 'Acme', theme: { color: 'red' } }, plan: 'pro' }
    const { lookup } = createTenantLookup(() => row)
    const tenant = await lookup('acme.io', event)
    expect(tenant).toEqual(row)
    expect(tenant).not.toBe(row)
    expect(Object.isFrozen(tenant)).toBe(true)
    expect(Object.isFrozen((tenant as typeof row).public.theme)).toBe(true)
    expect(Object.isFrozen(row)).toBe(false)
  })

  it('adds an empty public part to a tenant without one', async () => {
    const { lookup } = createTenantLookup(() => ({ id: 'acme' }))
    expect(await lookup('acme.io', event)).toEqual({ id: 'acme', public: {} })
  })

  it.each([
    ['an empty id', ' '],
    ['a number', 42],
    ['an object without an id', { public: {} }],
    ['public data that is not an object', { id: 'acme', public: 'Acme' }],
    ['site config that is not an object', { id: 'acme', site: 'Acme' }],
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
})
