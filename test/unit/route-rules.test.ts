import { describe, expect, it } from 'vitest'
import { transformRules } from '../../src/rules/transform'
import type { RuleInputs, Rules } from '../../src/rules/transform'
import { SCOPE_MIDDLEWARE } from '../../src/runtime/shared/scope'

const options: RuleInputs = {
  files: [],
  payloadExtraction: true,
  pages: new Map(),
  ignorePaths: [],
  prerender: [],
  vary: { headers: ['host', 'x-forwarded-host'], varyHeader: true },
}

describe('route rule transformation', () => {
  const page = '/account/login'
  const payload = page + '/_payload.json'
  const input: Rules = {
    '/account/**': { tenancy: 'tenant', swr: 13, appMiddleware: 'auth' },
    [page]: { tenancy: 'any', cache: false, appMiddleware: { auth: false, mark: true } },
    '/': { tenancy: 'apex', swr: 52, headers: { Vary: 'Origin' } },
  }

  it('can reprocess its own rules without mutating input or duplicating middleware and headers', () => {
    const before = structuredClone(input)
    const once = transformRules(input, options)
    const again = transformRules(once.rules, options, once.payloads)
    expect(again).toEqual(once)
    expect(input).toEqual(before)
    expect(once.rules['/']).toMatchObject({
      swr: 52, headers: { Vary: 'Origin, host, x-forwarded-host' },
      cache: { varies: ['host', 'x-forwarded-host'] },
    })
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

  it.each(['/a/:id', '/*/b', '/**/foo', 'GET /a'])('rejects unverified scope patterns like %s', (path) => {
    expect(() => transformRules({ [path]: { tenancy: 'tenant' } }, options)).toThrow('literal path')
  })
})
