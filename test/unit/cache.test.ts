import { describe, expect, it } from 'vitest'
import { disableSitemapStaticCache, resolveCacheOptions, varyCacheRulesByHost } from '../../src/cache'
import type { CacheableRouteRule } from '../../src/cache'

function vary(rules: Record<string, CacheableRouteRule>, varyHeader = false) {
  const result = varyCacheRulesByHost(rules, { varyHeader })
  return { rules, ...result }
}

describe('varyCacheRulesByHost', () => {
  it('adds host to varies of a cache rule', () => {
    const { rules, varied } = vary({ '/api/**': { cache: { maxAge: 60 } } })
    expect(rules['/api/**']).toEqual({ cache: { maxAge: 60, varies: ['host'] } })
    expect(varied).toEqual(['/api/**'])
  })

  it('keeps varies already set', () => {
    const { rules } = vary({ '/a': { cache: { varies: ['accept-language'] } }, '/b': { cache: { varies: ['Host'] } } })
    expect(rules['/a']!.cache).toEqual({ varies: ['accept-language', 'host'] })
    expect(rules['/b']!.cache).toEqual({ varies: ['Host'] })
  })

  it.each([
    [{ swr: 60 }, { swr: 60, cache: { varies: ['host'] } }],
    [{ swr: true }, { swr: true, cache: { varies: ['host'] } }],
    [{ swr: 60, cache: { staleMaxAge: 10 } }, { swr: 60, cache: { staleMaxAge: 10, varies: ['host'] } }],
  ])('turns %j into %j', (rule, expected) => {
    const { rules } = vary({ '/': rule })
    expect(rules['/']).toEqual(expected)
  })

  it.each([
    [{ cache: false as const }],
    [{ swr: 60, cache: false as const }],
    [{ swr: false }],
    [{ swr: 0 }],
    [{ prerender: true }],
    [{ headers: { 'x-frame-options': 'DENY' } }],
  ])('leaves %j alone', (rule) => {
    const { rules, varied } = vary({ '/': { ...rule } }, true)
    expect(rules['/']).toEqual(rule)
    expect(varied).toEqual([])
  })

  it('does not change the cache object of the original rule', () => {
    const cache = { maxAge: 60 }
    vary({ '/': { cache } })
    expect(cache).toEqual({ maxAge: 60 })
  })

  describe('with varyHeader', () => {
    it('adds a Vary header', () => {
      const { rules } = vary({ '/': { swr: 60 } }, true)
      expect(rules['/']!.headers).toEqual({ vary: 'host' })
    })

    it('appends to a Vary header already set, in any case', () => {
      const { rules } = vary({ '/': { swr: 60, headers: { 'Vary': 'Accept-Language', 'x-a': 'b' } } }, true)
      expect(rules['/']!.headers).toEqual({ 'Vary': 'Accept-Language, host', 'x-a': 'b' })
    })

    it.each(['host', 'Accept, Host', '*'])('keeps Vary: %s', (value) => {
      const { rules } = vary({ '/': { swr: 60, headers: { vary: value } } }, true)
      expect(rules['/']!.headers).toEqual({ vary: value })
    })
  })

  describe('with headers the tenant is resolved from', () => {
    const headers = ['host', 'x-forwarded-host', 'x-forwarded-proto']

    it('adds every header to varies', () => {
      const rules: Record<string, CacheableRouteRule> = { '/': { swr: 60, cache: { varies: ['X-Forwarded-Proto'] } } }
      varyCacheRulesByHost(rules, { headers, varyHeader: false })
      expect(rules['/']!.cache).toEqual({ varies: ['X-Forwarded-Proto', 'host', 'x-forwarded-host'] })
    })

    it('adds every header to Vary', () => {
      const rules: Record<string, CacheableRouteRule> = { '/': { swr: 60, headers: { vary: 'Host' } } }
      varyCacheRulesByHost(rules, { headers, varyHeader: true })
      expect(rules['/']!.headers).toEqual({ vary: 'Host, x-forwarded-host, x-forwarded-proto' })
    })
  })

  it('reports isr rules', () => {
    const { isr, varied } = vary({ '/a': { isr: 60 }, '/b': { isr: true }, '/c': { isr: false }, '/d': { swr: 1 } })
    expect(isr).toEqual(['/a', '/b'])
    expect(varied).toEqual(['/d'])
  })

  it('skips empty rules', () => {
    expect(vary({ '/': undefined as unknown as CacheableRouteRule }).varied).toEqual([])
  })
})

describe('resolveCacheOptions', () => {
  it('varies by host by default', () => {
    expect(resolveCacheOptions(undefined)).toEqual({ varyByHost: true })
    expect(resolveCacheOptions({})).toEqual({ varyByHost: true })
  })

  it('can be turned off', () => {
    expect(resolveCacheOptions({ varyByHost: false })).toEqual({ varyByHost: false })
  })

  it.each([
    [null, '"cache" must be an object'],
    [true, '"cache" must be an object'],
    [[], '"cache" must be an object'],
    [{ varyByHost: 'yes' }, '"cache.varyByHost" must be true or false'],
  ])('rejects %j', (value, message) => {
    expect(() => resolveCacheOptions(value as never)).toThrow(message)
  })
})

describe('disableSitemapStaticCache', () => {
  it('sets the cache age to 0 and keeps the rest', () => {
    expect(disableSitemapStaticCache('export default {"cacheMaxAgeSeconds":600,"sitemapName":"sitemap.xml"}'))
      .toBe('export default {"cacheMaxAgeSeconds":0,"sitemapName":"sitemap.xml"}')
  })

  it.each([
    ['a missing module', undefined],
    ['another kind of source', 'export const config = {}'],
    ['a source that is not JSON', 'export default { cacheMaxAgeSeconds: 600 }'],
    ['a value that is not an object', 'export default 600'],
  ])('returns null for %s', (_, source) => {
    expect(disableSitemapStaticCache(source)).toBeNull()
  })
})
