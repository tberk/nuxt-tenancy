import { describe, expect, it } from 'vitest'
import { publicPages, transformRules } from '../../src/rules/transform'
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
      [payload]: { ...next.rules[payload], cache: { swr: true, maxAge: 17 } },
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
