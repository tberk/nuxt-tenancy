import { describe, expect, it } from 'vitest'
import { fetchTargets, publicPages, transformRules } from '../../src/rules/transform'
import type { RuleInputs, Rules } from '../../src/rules/transform'
import { SCOPE_MIDDLEWARE } from '../../src/runtime/shared/scope'

const options: RuleInputs = {
  files: [],
  payloadExtraction: true,
  pages: new Map(),
  ignorePaths: [],
  prerender: [],
  cache: { nitroVersion: 2, headers: ['host', 'x-forwarded-host'] },
}

describe('pinned request targets', () => {
  it('only admits scanned literal GETs without an earlier response', () => {
    const handlers = [
      { route: '/api/all' }, { route: '/api/get', method: 'get' },
      { route: '/api/write', method: 'post' }, { route: '/api/middleware', middleware: true },
      ...['/page', '/api/:id', '/api/**', '/api/file', '/api/index', '/api/link/get', '/api/pre',
        '/api/generated', '/api/proxy/a', '/api/redirect'].map(route => ({ route })),
    ]
    const rules = {
      '/api/proxy/**': { proxy: '/api/**' },
      'GET /api/redirect': { redirect: '/api/get' },
      '/api/pre': { prerender: true },
    }
    const files = ['/api/file.zst', '/api/index/index.html.br', '/api/link/**']
    expect(fetchTargets(handlers, rules, files, ['/api/generated?q=1'])).toEqual(['/api/all', '/api/get'])
  })
})

describe('route rule transformation', () => {
  const page = '/account/login'
  const payload = page + '/_payload.json'
  const input: Rules = {
    '/account/**': { tenancy: 'tenant', swr: 13, appMiddleware: 'auth' },
    [page]: { tenancy: 'any', cache: false, appMiddleware: { auth: false, mark: true } },
    '/': { tenancy: 'apex', swr: 52, headers: { Vary: 'Origin' } },
  }

  it('reports the payload path even if a module supplies an undefined value', () => {
    expect(() => transformRules({ [payload]: undefined } as unknown as Rules, options))
      .toThrow(`Explicit payload rule at "${payload}"`)
  })

  it('recognizes literal Unicode pages without accepting encoded separators or ambiguous paths', () => {
    const paths = ['/café', '/%E6%9D%B1%E4%BA%AC', '/%2F', '/%252F', '/%3Aid', '/bad%C3', '/:id']
    expect(publicPages(new Map(paths.map(path => [path, 'any'])))).toEqual(['/caf%C3%A9', '/%E6%9D%B1%E4%BA%AC'])
    const pages = new Map([['/caf%C3%A9', 'tenant']])
    expect(() => transformRules({}, { ...options, pages, prerender: ['/café'] })).toThrow('conflicts with prerender')
    expect(() => transformRules({}, { ...options, pages, prerender: ['/other'] })).not.toThrow()
    expect(() => transformRules({ '/café': { tenancy: 'apex' } }, { ...options, prerender: ['/caf%C3%A9'] })).toThrow('conflicts with prerender')
    const first = transformRules({ '/café': { tenancy: 'tenant' } }, options)
    const encoded = Object.fromEntries(Object.entries(first.rules).map(([path, rule]) => [encodeURI(path), rule]))
    expect(transformRules(encoded, options, first.payloads).rules).toEqual(encoded)
    expect(() => transformRules(encoded, options)).toThrow('Explicit payload rule')
  })

  it('keeps a cached parent\'s variants on nested rules and every rule below the bootstrap path uncached', () => {
    // Nitro v3 replaces a parent's list with the one written on the child.
    const { rules } = transformRules({
      '/**': { cache: { maxAge: 60, swr: false, varies: ['X-Locale'] } },
      '/blog/**': { cache: { maxAge: 10, swr: false } },
      '/__tenancy/requests': { cache: { maxAge: 60, swr: false } },
      '/__tenancy/tenants': { swr: 60 },
    }, { ...options, cache: { ...options.cache, nitroVersion: 3 }, payloadExtraction: false })
    expect(rules['/blog/**']?.cache).toEqual({ maxAge: 10, swr: false, varies: ['host', 'x-forwarded-host', 'x-locale'] })
    expect(rules['/__tenancy/requests']).toEqual({ cache: false })
    expect(rules['/__tenancy/tenants']).toEqual({ cache: false })
  })

  it.each([2, 3] as const)('limits variants to the cache that serves the path on Nitro v%i', (nitroVersion) => {
    const settings = { ...options, cache: { nitroVersion, headers: ['host'] } }
    const cache = { maxAge: 60, swr: false }
    const rules: Rules = {
      '/pricing/plans': { headers: { Vary: 'X-Region' } },
      '/pricing/**': { cache: { ...cache, varies: ['Accept-Language'] }, headers: { Vary: 'Origin' } },
      '/pricing/sale': { cache },
      '/account/**': { cache: false, headers: { Vary: 'Cookie' } },
      '/account/profile': { headers: { Vary: '*' } },
      '/auth': { swr: false, headers: { Vary: 'Authorization' } },
      '/private/**': { cache: false },
      '/private/data': { headers: { Vary: 'Cookie' } },
      '/private/public': { cache: { ...cache, varies: ['X-Theme'] } },
      '/other': { cache },
      '/**': { cache: { ...cache, varies: ['X-Locale'] } },
    }
    const first = transformRules(rules, settings)
    expect(first.rules['/**']?.cache).toEqual({ ...cache, varies: ['X-Locale', 'host'] })
    expect(first.rules['/other']?.cache).toEqual({ ...cache, varies: ['host', 'x-locale'] })
    expect(first.rules['/private/public']?.cache).toEqual({ ...cache, varies: ['X-Theme', 'host', 'x-locale'] })
    for (const path of ['/pricing/**', '/pricing/sale']) {
      const rule = first.rules[path]!
      expect(rule.cache && rule.cache.varies?.map(name => name.toLowerCase()).sort())
        .toEqual(['accept-language', 'host', 'origin', 'x-locale', 'x-region'])
    }
    expect(transformRules(first.rules, settings, first.payloads)).toEqual(first)
    expect(() => transformRules({ ...rules, '/account/public': { cache } }, settings))
      .toThrow('Unsupported Vary "cookie" at "/account/public"')
  })

  it('keeps a maxAge-only child blocking under a numeric SWR parent on Nitro v2', () => {
    const { rules } = transformRules({
      '/**': { swr: 60, cache: { varies: ['X-Locale'] } },
      '/shop/**': { cache: { maxAge: 30 } },
    }, options)
    expect(rules['/**']?.swr).toBe(60)
    expect(rules['/shop/**']?.cache).toEqual({ maxAge: 30, swr: false, varies: ['host', 'x-forwarded-host', 'x-locale'] })
  })

  it('distinguishes a numeric SWR child from a header-only child and an SWR reset', () => {
    const { rules } = transformRules({
      '/**': { swr: 10 },
      '/shop/**': { swr: 60, headers: { Vary: 'Origin' } },
      '/shop/item': { headers: { Vary: 'Accept' } },
      '/shop/cart/**': { swr: false },
      '/shop/cart/user': { headers: { Vary: 'Cookie' } },
    }, options)
    expect(rules['/**']?.cache).toEqual({ varies: ['host', 'x-forwarded-host'] })
    expect(rules['/shop/**']?.cache).toEqual({ varies: ['host', 'x-forwarded-host', 'origin', 'accept'] })
  })

  it('only treats a matching subtree as a cache reset', () => {
    const rules = {
      '/**': { swr: 10 },
      '/account/**': { cache: false },
      '/ACCOUNT/user': { headers: { Vary: 'Cookie' } },
    } as const
    expect(() => transformRules(rules, options)).not.toThrow()
    expect(() => transformRules(rules, { ...options, sensitive: true })).toThrow('Unsupported Vary "cookie" at "/**"')
    expect(() => transformRules({ ...rules, '/account/**': {}, '/account/:id/details': { cache: false } }, options))
      .toThrow('Unsupported Vary "cookie" at "/**"')
  })

  it('can reprocess its own rules without mutating input or duplicating middleware and headers', () => {
    const before = structuredClone(input)
    const once = transformRules(input, options)
    const again = transformRules(once.rules, options, once.payloads)
    expect(again).toEqual(once)
    expect(input).toEqual(before)
    expect(once.rules['/']).toMatchObject({
      swr: 52, headers: { Vary: 'Origin' },
      cache: { varies: ['host', 'x-forwarded-host', 'origin'] },
    })
    // The bootstrap and development endpoints stay out of every cache.
    expect(once.rules['/__tenancy']).toEqual({ cache: false })
    expect(once.rules['/__tenancy/**']).toEqual({ cache: false })
    expect(once.rules['/_payload.json']?.tenancy).toBe('apex')
    expect(once.rules[page]?.cache).toBe(false)
    expect(once.rules[payload]).toEqual({
      tenancy: 'any',
      appMiddleware: { auth: false, mark: true, [SCOPE_MIDDLEWARE.tenant]: false, [SCOPE_MIDDLEWARE.apex]: false },
    })
  })

  it('replaces a previous projection, leaves cache generation to Nuxt and checks it afterwards', () => {
    const first = transformRules({ [page]: input[page]! }, options)
    const next = transformRules({ ...first.rules, [page]: { tenancy: 'apex', swr: 17 } }, options, first.payloads)
    expect(next.rules[payload]?.tenancy).toBe('apex')
    const generated = {
      ...next.rules,
      [page]: { ...next.rules[page], cache: { swr: true, maxAge: 17 } },
      // On Nitro v2 Nuxt copies the numeric swr along with the normalized cache.
      [payload]: { ...next.rules[payload], swr: 17, cache: { swr: true, maxAge: 17 } },
    }
    const result = transformRules(generated, options, next.payloads, true)
    expect(result.rules[payload]).toMatchObject({
      tenancy: 'apex', cache: { swr: true, maxAge: 17, varies: ['host', 'x-forwarded-host'] },
    })
    expect(transformRules(result.rules, options, result.payloads, true)).toEqual(result)
    expect(() => transformRules(generated, options, next.payloads)).toThrow('Explicit payload rule')
    expect(() => transformRules({ ...generated, [payload]: { ...generated[payload], cache: false } }, options, next.payloads, true)).toThrow('disagrees')
  })

  it('drops stale scope markers when an update restores inheritance', () => {
    const first = transformRules(input, options)
    const update = { ...first.rules, [page]: { ...first.rules[page], tenancy: undefined } }
    const next = transformRules(update, options, first.payloads)
    for (const path of [page, payload]) {
      expect(next.rules[path]?.tenancy).toBeUndefined()
      expect(next.rules[path]?.appMiddleware).toEqual({ auth: false, mark: true })
    }
  })

  it('leaves payloads absent when Nuxt disables extraction', () => {
    const result = transformRules(input, { ...options, payloadExtraction: false })
    expect(result.payloads).toEqual({})
    expect(result.rules[page]?.tenancy).toBe('any')
  })

  it('permits a fully reset subtree and keeps exact resets local', () => {
    const rules = { ...input, '/account/public/**': { tenancy: 'any' } }
    expect(() => transformRules(rules, { ...options, prerender: [page], ignorePaths: ['/account/public', '/accounts'] })).not.toThrow()
    expect(() => transformRules(rules, { ...options, ignorePaths: [page] })).toThrow('exclusion')
    expect(() => transformRules(rules, { ...options, prerender: [page + '/private'] })).toThrow('prerender')
  })

  it.each([
    ['/account', { redirect: '/new' }],
    ['/account/:id', { proxy: '/other' }],
    ['/account/**', { tenancy: 'apex', redirect: '/other' }],
    ['/ACCOUNT/log', { proxy: '/other' }],
    ['GET /account/log', { redirect: '/other' }],
    ['/account/privacy', { prerender: true }],
  ] as const)('rejects overlapping rules on %s', (path, rule) => {
    expect(() => transformRules({ ...input, [path]: rule }, options)).toThrow('conflicts with')
  })

  it.each([
    { prerender: ['/**'] }, { files: ['/billing/index.html.gz'] },
    { ignorePaths: ['/'] }, { ignorePaths: ['/__tenancy'] }, { ignorePaths: ['/billing/'] },
    { files: ['/billing/index.html'] }, { files: ['/billing/_payload.json'] }, { files: ['/__tenancy'] },
    { prerender: ['/billing/_payload.json'] },
  ])('checks page scopes and bootstrap against %j', (constraints) => {
    const pages = new Map([['/billing', 'tenant']])
    expect(() => transformRules({}, { ...options, ...constraints, pages })).toThrow('conflicts with')
  })

  it.each(['/a/:id', '/*/b', '/**/foo', 'GET /a', '/a%2Fb', '/a%252Fb', '/%C3'])('rejects unverified scope patterns like %s', (path) => {
    expect(() => transformRules({ [path]: { tenancy: 'tenant' } }, options)).toThrow('literal path')
  })
})

describe('Sitemap routes', () => {
  const sitemap = { redirect: '/app/sitemap_index.xml' }
  const input = { ...options, sitemap }
  const cache = { maxAge: 60, swr: false }

  it.each([
    ['/**', { cache }],
    ['GET /SITEMAP.XML', { headers: { 'Cache-Control': 'public' } }],
    ['/sitemap_index.xml/', { isr: 60 }],
    ['/__sitemap__/new-5.xml', { proxy: 'https://other.example' }],
    ['/__sitemap__/:name', { prerender: true }],
    ['/sitemap.xml', { redirect: '/other.xml' }],
    ['/sitemap.xml', { headers: { 'X-Sitemap-Prerendered': 'today' } }],
  ] as const)('rejects a conflicting rule on %s', (path, rule) => {
    expect(() => transformRules({ [path]: rule }, input)).toThrow('Unsafe sitemap')
  })

  it('limits feeds to scanned uncached GETs without static or earlier responses', () => {
    const handlers = ['/api/feeds/:owner', '/api/cached', '/api/public', '/api/static/:id', '/api/**', '/api/moved', '/docs'].map(route => ({ route }))
    const rules = {
      '/api/cached': { cache },
      '/api/public': { headers: { 'cache-control': 'public' } },
      '/api/moved': { redirect: '/api/cached' },
    }
    expect(fetchTargets(handlers, rules, ['/api/static/acme'], [], 'sitemap')).toEqual(['/api/feeds/:owner'])
    expect(fetchTargets(handlers, rules, [], ['/api/feeds/globex', '/api/static/first'], 'sitemap')).toEqual([])
  })

  it('only accepts the fixed multi-sitemap redirect', () => {
    const rules = { '/sitemap.xml': { redirect: { to: sitemap.redirect }, prerender: false } }
    expect(() => transformRules(rules, input)).not.toThrow()
    expect(() => transformRules(rules, { ...options, sitemap: {} })).toThrow('Unsafe sitemap redirect')
  })

  it('checks generated files for Sitemap while keeping scope checks on public assets', () => {
    const rules = { '/**': { tenancy: 'tenant' }, '/about': { tenancy: 'any', prerender: true } }
    const sitemapOutput = ['/_nuxt/client.js', '/about/index.html']
    expect(() => transformRules(rules, { ...input, sitemapOutput })).not.toThrow()
    expect(() => transformRules(rules, { ...input, sitemapOutput, files: ['/about/index.html'] })).toThrow('conflicts with static file')
    expect(() => transformRules(rules, { ...input, sitemapOutput: ['/sitemap.xml.gz'] })).toThrow('Unsafe sitemap public asset')
  })

  it('checks exclusions, static variants, generated rules and late prerender targets', () => {
    expect(() => transformRules({}, { ...input, ignorePaths: ['/__sitemap__'] })).toThrow('Unsafe sitemap exclusion')
    expect(() => transformRules({}, { ...input, files: ['/sitemap.xml.gz'] })).toThrow('Unsafe sitemap public asset')
    expect(() => transformRules({}, { ...input, files: ['/sitemap_index.xml/index.html.br'] })).toThrow('Unsafe sitemap public asset')
    expect(() => transformRules({}, { ...input, prerender: ['/__sitemap__/products-0.xml?x'] })).toThrow('Unsafe sitemap prerender')
    expect(() => transformRules({ '/sitemap.xml': { cache } }, input, {}, true)).toThrow('Unsafe sitemap cache')
  })

  it('leaves other routes alone and only reserves Sitemap paths when enabled', () => {
    expect(() => transformRules({ '/sitemap.xml': { cache } }, options)).not.toThrow()
    expect(() => transformRules({ '/sitemap.xml': { cache: false }, '/news/**': { cache } }, {
      ...input, files: ['/sitemap.svg'], prerender: ['/about'], ignorePaths: ['/health'],
    })).not.toThrow()
  })
})
