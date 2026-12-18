import { describe, expect, it } from 'vitest'
import { checkCacheDefaults, disableSitemapStaticCache, getVaryNames, isCached, prepareCacheRules } from '../../src/cache'
import type { CacheableRouteRule } from '../../src/cache'
import { mergeVary, serializeCacheIdentity } from '../../src/runtime/shared/cache'
import type { CacheIdentity } from '../../src/runtime/shared/cache'
import { resolveOptions } from '../../src/runtime/shared'

type Rules = Record<string, CacheableRouteRule>

function prepare(rules: Rules, nitroVersion: 2 | 3 = 2, headers = ['host']) {
  const cached = prepareCacheRules(rules, { nitroVersion, headers })
  return { rules, cached }
}

const blocking = { maxAge: 60, swr: false }

describe('prepareCacheRules', () => {
  it.each([2, 3] as const)('accepts an explicit blocking cache on Nitro v%i', (major) => {
    const { rules, cached } = prepare({ '/api/**': { cache: { ...blocking } } }, major)
    expect(rules['/api/**']).toEqual({ cache: { ...blocking, varies: ['host'] } })
    expect(cached).toEqual(['/api/**'])
  })

  it('accepts numeric swr on Nitro v2, before and after Nitro normalizes it', () => {
    const { rules, cached } = prepare({
      '/raw': { swr: 60 },
      '/normalized': { swr: 60, cache: { swr: true, maxAge: 60 } },
      '/varied': { swr: 60, cache: { varies: ['Accept-Language'] } },
    })
    expect(rules['/raw']).toEqual({ swr: 60, cache: { varies: ['host'] } })
    expect(rules['/normalized']!.cache).toEqual({ swr: true, maxAge: 60, varies: ['host'] })
    expect(rules['/varied']!.cache).toEqual({ varies: ['Accept-Language', 'host'] })
    expect(cached).toEqual(['/raw', '/normalized', '/varied'])
  })

  it.each([
    [{ swr: 60 }],
    [{ swr: true }],
    [{ cache: { maxAge: 60, swr: true } }],
    [{ swr: 60, cache: { ...blocking } }],
  ])('rejects %j on Nitro v3', (rule) => {
    expect(() => prepare({ '/': rule }, 3)).toThrow('Nitro v3 can pair a refreshed response with stale headers')
  })

  it.each([
    [{ swr: true }, 'Unsupported "swr"'],
    [{ swr: 0 }, 'Unsupported "swr"'],
    [{ swr: 1.5 }, 'Unsupported "swr"'],
    [{ swr: -1 }, 'Unsupported "swr"'],
    [{ swr: 60, cache: { maxAge: 10, swr: false } }, 'Conflicting cache settings'],
    [{ swr: 60, cache: { maxAge: -5, swr: 'bad' } }, 'Conflicting cache settings'],
    [{ swr: 60, cache: { maxAge: 10, swr: true } }, 'Conflicting cache settings'],
    [{ swr: 60, cache: { maxAge: 60, swr: false } }, 'Conflicting cache settings'],
    [{ cache: true }, 'Unsupported "cache"'],
    [{ cache: [] }, 'Unsupported "cache"'],
    [{ cache: {} }, 'Set a "maxAge" above zero and "swr: false"'],
    [{ cache: { maxAge: 60 } }, 'Set a "maxAge" above zero and "swr: false"'],
    [{ cache: { maxAge: 60, swr: true } }, 'Set a "maxAge" above zero and "swr: false"'],
    [{ cache: { swr: false } }, 'Set a "maxAge" above zero and "swr: false"'],
    [{ cache: { maxAge: 0, swr: false } }, 'Set a "maxAge" above zero and "swr: false"'],
    [{ cache: { ...blocking, getKey: () => 'shared' } }, 'Unsupported "cache.getKey"'],
    [{ cache: { ...blocking, headersOnly: true } }, 'Unsupported "cache.headersOnly"'],
    [{ cache: { ...blocking, allowQuery: false } }, 'Unsupported "cache.allowQuery"'],
    [{ cache: { ...blocking, allowQuery: ['page'] } }, 'Unsupported "cache.allowQuery"'],
    [{ cache: { ...blocking, staleMaxAge: 10 } }, 'Unsupported "cache.staleMaxAge"'],
    [{ cache: { ...blocking, base: 'redis' } }, 'Unsupported "cache.base"'],
    [{ cache: { ...blocking, allowCookies: ['theme'] } }, 'Unsupported "cache.allowCookies"'],
    [{ cache: { ...blocking, varies: 'host' } }, 'Unsupported "cache.varies"'],
    [{ cache: { ...blocking, varies: ['Cookie'] } }, 'Unsupported cache variant "Cookie"'],
    [{ cache: { ...blocking, varies: ['authorization'] } }, 'Unsupported cache variant "authorization"'],
    [{ cache: { ...blocking, varies: ['If-None-Match'] } }, 'Unsupported cache variant "If-None-Match"'],
    [{ cache: { ...blocking, varies: ['a, b'] } }, 'Unsupported cache variant "a, b"'],
    [{ cache: { ...blocking }, headers: { Vary: '*' } }, 'Unsupported Vary "*"'],
    [{ cache: { ...blocking }, headers: { vary: 'Accept, Cookie' } }, 'Unsupported Vary "cookie"'],
    [{ cache: { ...blocking }, redirect: '/' }, 'Remove "redirect" or the cache'],
    [{ cache: { ...blocking }, proxy: '/other' }, 'Remove "proxy" or the cache'],
    [{ swr: 60, prerender: true }, 'Remove "prerender" or the cache'],
  ])('rejects %j', (rule, message) => {
    expect(() => prepare({ '/': rule as CacheableRouteRule })).toThrow(message)
    expect(() => prepare({ '/': rule as CacheableRouteRule })).toThrow('"/"')
  })

  it.each([
    [{ cache: false as const }],
    [{ swr: 60, cache: false as const }],
    [{ swr: false }],
    [{ isr: false }],
    [{ prerender: true }],
    [{ headers: { 'x-frame-options': 'DENY', 'vary': '*' } }],
    [{ redirect: '/' }],
  ])('leaves %j alone', (rule) => {
    const { rules, cached } = prepare({ '/': { ...rule } })
    expect(rules['/']).toEqual(rule)
    expect(cached).toEqual([])
  })

  it.each([
    ['explicit', { '/a': { isr: 60 } }],
    ['boolean', { '/a': { isr: true } }],
    ['zero', { '/a': { isr: 0 } }],
    ['bootstrap', { '/__tenancy': { isr: 60, cache: false } }],
    ['wildcard', { '/**': { isr: true } }],
    ['beside a cache', { '/a': { isr: 60, cache: { ...blocking } } }],
  ] as [string, Rules][])('rejects %s platform ISR on both builders', (_, rules) => {
    for (const major of [2, 3] as const) {
      expect(() => prepare(structuredClone(rules), major)).toThrow('Remove "isr" from the route rule at')
    }
  })

  it('adds the headers the host and scheme are read from once, in any case', () => {
    const { rules } = prepare({ '/': { cache: { ...blocking, varies: ['X-Forwarded-Proto', 'Host'] } } }, 3, ['host', 'x-forwarded-host', 'x-forwarded-proto'])
    expect(rules['/']!.cache).toEqual({ ...blocking, varies: ['X-Forwarded-Proto', 'Host', 'x-forwarded-host'] })
  })

  it('keys the request headers named by the rule\'s own and inherited Vary', () => {
    const rules: Rules = { '/': { cache: { ...blocking }, headers: { 'Vary': 'Origin, Accept', 'x-a': 'b' } } }
    prepareCacheRules(rules, { nitroVersion: 3, headers: ['host'], inheritedVary: () => ['x-theme', 'accept'] })
    expect(rules['/']).toEqual({
      cache: { ...blocking, varies: ['host', 'origin', 'accept', 'x-theme'] },
      headers: { 'Vary': 'Origin, Accept', 'x-a': 'b' },
    })
    expect(() => prepareCacheRules({ '/': { cache: { ...blocking } } }, { nitroVersion: 3, headers: ['host'], inheritedVary: () => ['cookie'] }))
      .toThrow('Unsupported Vary "cookie"')
  })

  it('requires a timed parent for the island rule Nuxt adds on Nitro v3', () => {
    const island = { cache: { allowQuery: true } }
    const root = { cache: blocking }
    expect(prepare({ '/__nuxt_island/**': structuredClone(island), '/**': root }, 3).rules['/__nuxt_island/**'])
      .toEqual({ cache: { allowQuery: true, varies: ['host'] } })
    for (const cache of [{}, { allowQuery: true }]) {
      expect(() => prepare({ '/__nuxt_island/**': { cache } }, 3)).toThrow('Set a "maxAge"')
      expect(() => prepare({ '/**': { cache: false }, '/__nuxt_island/**': { cache } }, 3)).toThrow('Set a "maxAge"')
    }
    expect(() => prepare({ '/**': root, '/__nuxt_island/**': { cache: {} } }, 3)).toThrow('Set a "maxAge"')
    expect(() => prepare({ '/**': root, '/__nuxt_island/**': island }, 2)).toThrow('Set a "maxAge"')
    expect(() => prepare({ '/**': root, '/other/**': island }, 3)).toThrow('Set a "maxAge"')
  })

  it('is stable when applied again and keeps the original cache object', () => {
    const cache = { ...blocking }
    const { rules } = prepare({ '/': { cache } })
    const once = structuredClone(rules)
    expect(prepare(rules).rules).toEqual(once)
    expect(cache).toEqual(blocking)
  })

  it('skips empty rules', () => {
    expect(prepare({ '/': undefined as unknown as CacheableRouteRule }).cached).toEqual([])
  })
})

describe('isCached', () => {
  it.each([
    [{ swr: 60 }, true],
    [{ swr: true }, true],
    [{ cache: {} }, true],
    [{ swr: 60, cache: false as const }, false],
    [{ swr: 0 }, false],
    [{}, false],
    [undefined, false],
  ])('%j is %s', (rule, expected) => {
    expect(isCached(rule)).toBe(expected)
  })
})

describe('getVaryNames', () => {
  it('reads every Vary header in lowercase', () => {
    expect(getVaryNames({ headers: { 'Vary': 'Origin,  Accept-Language', 'vary': 'x-a', 'x-b': 'Vary' } })).toEqual(['origin', 'accept-language', 'x-a'])
    expect(getVaryNames({})).toEqual([])
  })
})

describe('checkCacheDefaults', () => {
  it('accepts the whole-query default of Nuxt\'s v3 builder', () => {
    expect(() => checkCacheDefaults(undefined)).not.toThrow()
    expect(() => checkCacheDefaults({ allowQuery: true })).not.toThrow()
  })

  it.each([{ allowQuery: false }, { swr: true }, { maxAge: 60 }, { varies: ['cookie'] }, { allowCookies: ['a'] }])('rejects %j', (defaults) => {
    expect(() => checkCacheDefaults(defaults)).toThrow('Unsupported Nitro option "cache.defaults.')
  })
})

describe('mergeVary', () => {
  it('adds names once, in any case, and keeps the response\'s own', () => {
    expect(mergeVary(null, ['host', 'accept'])).toBe('host, accept')
    expect(mergeVary('Accept, Origin', ['host', 'accept', 'ORIGIN'])).toBe('Accept, Origin, host')
    expect(mergeVary('Origin, accept, origin', ['host'])).toBe('Origin, accept, host')
    expect(mergeVary('', [])).toBe('')
  })

  it('keeps a wildcard', () => {
    expect(mergeVary('Accept, *', ['host'])).toBe('*')
  })
})

describe('serializeCacheIdentity', () => {
  const base: CacheIdentity = {
    state: 'tenant', tenantId: 'acme', scheme: 'http', authority: 'shop.localhost', host: 'shop.localhost', simulated: false,
    method: 'GET', pathname: '/app/cached', search: '?q=1', headers: [['host', 'shop.localhost'], ['accept-language', 'en']],
  }

  it.each([
    ['a new owner of the address', { tenantId: 'globex' }],
    ['an ID in another case', { tenantId: 'Acme' }],
    ['the apex becoming a tenant address', { state: 'apex', tenantId: null }],
    ['a reserved host', { state: 'reserved', tenantId: null }],
    ['a continued unknown host', { state: 'unknown', tenantId: null }],
    ['an excluded path', { state: 'excluded', tenantId: null, host: null }],
    ['the scheme', { scheme: 'https' }],
    ['a port', { authority: 'shop.localhost:8443' }],
    ['a simulated host', { host: 'acme.localhost', simulated: true }],
    ['a simulation of the same host', { simulated: true }],
    ['the method', { method: 'HEAD' }],
    ['the path', { pathname: '/app/cached/_payload.json' }],
    ['the query', { search: '?q=1&q=2' }],
    ['a header value', { headers: [['host', 'shop.localhost'], ['accept-language', 'fr']] }],
    ['a missing header', { headers: [['host', 'shop.localhost'], ['accept-language', null]] }],
  ] as [string, Partial<CacheIdentity>][])('separates %s', (_, change) => {
    expect(serializeCacheIdentity({ ...base, ...change })).not.toBe(serializeCacheIdentity(base))
  })

  it('keeps fields apart whatever their content', () => {
    const a = serializeCacheIdentity({ ...base, pathname: '/a","?x', search: '' })
    const b = serializeCacheIdentity({ ...base, pathname: '/a', search: '","?x' })
    expect(a).not.toBe(b)
    expect(serializeCacheIdentity({ ...base, tenantId: null, state: 'tenant' })).not.toBe(serializeCacheIdentity({ ...base, tenantId: 'null' }))
  })
})

describe('the removed cache option', () => {
  it.each([{ cache: { varyByHost: false } }, { cache: {} }, { cache: undefined }])('rejects %j', (options) => {
    expect(() => resolveOptions(options as never)).toThrow('Remove "cache". Route caches are always partitioned by tenant.')
  })
})

describe('disableSitemapStaticCache', () => {
  it('sets the cache age to 0 and keeps the rest', () => {
    expect(disableSitemapStaticCache('export default {"cacheMaxAgeSeconds":600,"sitemapName":"sitemap.xml"}'))
      .toBe('export default {"cacheMaxAgeSeconds":0,"sitemapName":"sitemap.xml"}')
  })

  it('keeps a cache the app already turned off', () => {
    const source = 'export default {"cacheMaxAgeSeconds":false,"sitemapName":"sitemap.xml"}'
    expect(disableSitemapStaticCache(source)).toBe(source)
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
