import { describe, expect, it, vi } from 'vitest'
import { checkScopePages, checkScopeRules, getRuleScope, getScopePath, isInScope, isTenancyScope, SCOPE_MIDDLEWARE, stripBase, warnInvalidScope, withScopeMiddleware } from '../../src/runtime/shared'
import type { Tenancy } from '../../src/runtime/shared'

const tenant: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'acme.example.com', resolver: 'subdomain' }
const pathTenant: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'example.com', resolver: 'path', pathPrefix: '/acme' }
const apex: Tenancy = { state: 'apex', tenantId: null, host: 'example.com', rootDomain: 'example.com' }
const www: Tenancy = { state: 'apex', tenantId: null, host: 'www.example.com', rootDomain: 'example.com', subdomain: 'www' }
const reserved: Tenancy = { state: 'apex', tenantId: null, host: 'admin.example.com', rootDomain: 'example.com', subdomain: 'admin', reserved: true }
const unknown: Tenancy = { state: 'unknown', tenantId: null, host: 'evil.test', reason: 'no-match' }

describe('isInScope', () => {
  it.each([undefined, null, 'any'])('serves every request with the scope %j', (scope) => {
    for (const tenancy of [tenant, pathTenant, apex, www, reserved, unknown])
      expect(isInScope(scope, tenancy)).toBe(true)
  })

  it('serves "tenant" to tenants, however they were found', () => {
    expect(isInScope('tenant', tenant)).toBe(true)
    expect(isInScope('tenant', pathTenant)).toBe(true)
    for (const tenancy of [apex, www, reserved, unknown])
      expect(isInScope('tenant', tenancy)).toBe(false)
  })

  it('serves "apex" to the root domains and their apex subdomains', () => {
    expect(isInScope('apex', apex)).toBe(true)
    expect(isInScope('apex', www)).toBe(true)
    for (const tenancy of [tenant, pathTenant, reserved, unknown])
      expect(isInScope('apex', tenancy)).toBe(false)
  })

  it.each(['tenants', 'Tenant', '', true, false, 0, {}])('serves no request with the invalid scope %j', (scope) => {
    for (const tenancy of [tenant, apex, unknown])
      expect(isInScope(scope, tenancy)).toBe(false)
  })
})

describe('isTenancyScope', () => {
  it('accepts the three scopes only', () => {
    for (const scope of ['tenant', 'apex', 'any'])
      expect(isTenancyScope(scope)).toBe(true)
    for (const scope of ['all', 'Tenant', '', null, undefined, true, ['tenant']])
      expect(isTenancyScope(scope)).toBe(false)
  })
})

describe('getScopePath', () => {
  it.each([
    ['/dashboard/_payload.json', '/dashboard'],
    ['/dashboard/settings/_payload.json', '/dashboard/settings'],
    ['/_payload.json', '/'],
    ['/dashboard/_payload.js', '/dashboard'],
    ['/_payload.js', '/'],
  ])('reads %j as the payload of %j', (path, page) => {
    expect(getScopePath(path)).toBe(page)
  })

  it.each([
    '/',
    '/dashboard',
    '/dashboard/',
    '/api/_payload.json/items',
    '/dashboard/_payload.jsonp',
    '/dashboard/my_payload.json',
    '/dashboard/_payload.json/',
  ])('leaves %j as it is', (path) => {
    expect(getScopePath(path)).toBe(path)
  })
})

describe('stripBase', () => {
  it.each([
    ['/pricing', '/', '/pricing'],
    ['/pricing', undefined, '/pricing'],
    ['/pricing', '', '/pricing'],
    ['/app/pricing', '/app/', '/pricing'],
    ['/app/pricing', '/app', '/pricing'],
    ['/app', '/app/', '/'],
    ['/app/', '/app/', '/'],
    ['/a/b/pricing', '/a/b/', '/pricing'],
    // Outside the base, and a path that only starts with its letters.
    ['/pricing', '/app/', '/pricing'],
    ['/apple', '/app/', '/apple'],
    // A relative base is resolved in the browser and is in no request path.
    ['/pricing', './', '/pricing'],
  ])('reads %j below %j as %j', (path, base, expected) => {
    expect(stripBase(path, base)).toBe(expected)
  })
})

describe('checkScopeRules', () => {
  it('accepts rules with a valid scope or none', () => {
    expect(checkScopeRules({
      '/dashboard/**': { tenancy: 'tenant' },
      '/pricing': { tenancy: 'apex', swr: 60 },
      '/open': { tenancy: 'any' },
      '/old': { redirect: '/new' },
      '/empty': {},
      '/missing': undefined,
    })).toEqual({ errors: [], warnings: [] })
  })

  it.each(['tenants', 'TENANT', '', true, null, 1, ['tenant']])('reports the invalid scope %j', (tenancy) => {
    const { errors, warnings } = checkScopeRules({ '/dashboard/**': { tenancy } })
    expect(warnings).toEqual([])
    expect(errors).toHaveLength(1)
    expect(errors[0]!.route).toBe('/dashboard/**')
    expect(errors[0]!.message).toContain('"/dashboard/**"')
    expect(errors[0]!.message).toContain('"tenant", "apex", "any"')
    expect(errors[0]!.message).toContain(JSON.stringify(tenancy))
  })

  it('warns about a scope next to a redirect or a proxy', () => {
    const { errors, warnings } = checkScopeRules({
      '/old': { tenancy: 'tenant', redirect: '/new' },
      '/proxied/**': { tenancy: 'apex', proxy: { to: 'https://example.com/**' } },
      '/both': { tenancy: 'tenant', redirect: { to: '/new', status: 301 }, proxy: 'https://example.com' },
    })
    expect(errors).toEqual([])
    expect(warnings.map(warning => warning.route)).toEqual(['/old', '/proxied/**', '/both'])
    expect(warnings[0]!.message).toContain('"redirect"')
    expect(warnings[1]!.message).toContain('"proxy"')
    expect(warnings[2]!.message).toContain('"redirect" and "proxy"')
  })

  it('reports an invalid scope next to a redirect as an error alone', () => {
    const { errors, warnings } = checkScopeRules({ '/old': { tenancy: 'tenants', redirect: '/new' } })
    expect(errors.map(error => error.route)).toEqual(['/old'])
    expect(warnings).toEqual([])
  })

  it('does not warn when the scope is "any" or the redirect is off', () => {
    expect(checkScopeRules({
      '/old': { tenancy: 'any', redirect: '/new' },
      '/kept': { tenancy: 'tenant', redirect: false },
    }).warnings).toEqual([])
  })
})

describe('withScopeMiddleware', () => {
  const { tenant: forTenant, apex: forApex } = SCOPE_MIDDLEWARE

  it('writes the scope of a rule into its appMiddleware', () => {
    expect(withScopeMiddleware({
      '/app/**': { tenancy: 'tenant' },
      '/pricing': { tenancy: 'apex' },
      '/app/login': { tenancy: 'any' },
    })).toEqual({
      '/app/**': { tenancy: 'tenant', appMiddleware: { [forTenant]: true, [forApex]: false } },
      '/pricing': { tenancy: 'apex', appMiddleware: { [forTenant]: false, [forApex]: true } },
      '/app/login': { tenancy: 'any', appMiddleware: { [forTenant]: false, [forApex]: false } },
    })
  })

  it('keeps the middleware the app set, however it was written', () => {
    const scope = { [forTenant]: true, [forApex]: false }
    const rules = withScopeMiddleware({
      '/a': { tenancy: 'tenant', appMiddleware: 'auth' },
      '/b': { tenancy: 'tenant', appMiddleware: ['auth', 'audit'] },
      '/c': { tenancy: 'tenant', appMiddleware: { auth: true, audit: false } },
    })
    expect(rules['/a'].appMiddleware).toEqual({ auth: true, ...scope })
    expect(rules['/b'].appMiddleware).toEqual({ auth: true, audit: true, ...scope })
    expect(rules['/c'].appMiddleware).toEqual({ auth: true, audit: false, ...scope })
  })

  it('leaves rules without a scope, and with an invalid one, as they are', () => {
    const rules = {
      '/blog/**': { swr: 60, appMiddleware: 'auth' },
      '/typo': { tenancy: 'tenants' },
      '/empty': undefined,
    }
    const result = withScopeMiddleware(rules)
    expect(result).toEqual(rules)
    expect(result['/blog/**']).toBe(rules['/blog/**'])
  })

  it('returns new objects, and gives the same result when applied again', () => {
    const rules = { '/app/**': { tenancy: 'tenant', appMiddleware: ['auth'] } }
    const once = withScopeMiddleware(rules)
    expect(once).not.toBe(rules)
    expect(rules['/app/**']).toEqual({ tenancy: 'tenant', appMiddleware: ['auth'] })
    expect(withScopeMiddleware(once)).toEqual(once)
  })
})

describe('getRuleScope', () => {
  const { tenant: forTenant, apex: forApex } = SCOPE_MIDDLEWARE

  it('reads the scope back from the appMiddleware of a route', () => {
    expect(getRuleScope({ [forTenant]: true, [forApex]: false })).toBe('tenant')
    expect(getRuleScope({ [forTenant]: false, [forApex]: true, auth: true })).toBe('apex')
  })

  it('reads no scope when both are off, as after a reset with "any"', () => {
    expect(getRuleScope({ [forTenant]: false, [forApex]: false })).toBeUndefined()
  })

  it('reads no scope from the middleware of the app alone, or from none', () => {
    expect(getRuleScope({ auth: true })).toBeUndefined()
    expect(getRuleScope(undefined)).toBeUndefined()
    expect(getRuleScope(null)).toBeUndefined()
    expect(getRuleScope('auth')).toBeUndefined()
  })
})

describe('checkScopePages', () => {
  it('accepts pages with a valid scope or none', () => {
    expect(checkScopePages([
      { path: '/', meta: {} },
      { path: '/pricing', meta: { tenancy: 'apex' } },
      { path: '/app', meta: { tenancy: 'tenant' }, children: [{ path: 'login', meta: { tenancy: 'any' } }, { path: '' }] },
      { path: '/about' },
    ])).toEqual([])
  })

  it('reports a value that is not a scope, with the route and the file', () => {
    const errors = checkScopePages([{ path: '/pricing', file: '/app/pages/pricing.vue', meta: { tenancy: 'apx' } }])
    expect(errors).toHaveLength(1)
    expect(errors[0]!.route).toBe('/pricing')
    expect(errors[0]!.message).toBe('The page meta "tenancy" of "/pricing" (/app/pages/pricing.vue) must be one of "tenant", "apex", "any". Got "apx".')
    expect(checkScopePages([{ path: '/pricing', file: '/app/pages/pricing.vue', meta: { tenancy: 'apx' } }], file => file.slice(5))[0]!.message).toContain('(pages/pricing.vue)')
  })

  it('reports child pages by their full path', () => {
    const errors = checkScopePages([{ path: '/app', children: [{ path: 'settings', meta: { tenancy: true } }, { path: '/elsewhere', meta: { tenancy: 1 } }] }])
    expect(errors.map(issue => issue.route)).toEqual(['/app/settings', '/elsewhere'])
    expect(errors[0]!.message).toContain('Got true.')
  })
})

describe('warnInvalidScope', () => {
  it('logs a scope that is none of the three once per subject', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    warnInvalidScope('The page meta "tenancy" of "/reports"', 'tenants')
    warnInvalidScope('The page meta "tenancy" of "/reports"', 'tenants')
    warnInvalidScope('The page meta "tenancy" of "/billing"', undefined)
    expect(warn.mock.calls.map(call => call[0])).toEqual([
      '[nuxt-tenancy] The page meta "tenancy" of "/reports" must be one of "tenant", "apex", "any". Got "tenants", so the page is served to no host.',
      '[nuxt-tenancy] The page meta "tenancy" of "/billing" must be one of "tenant", "apex", "any". Got undefined, so the page is served to no host.',
    ])
    warn.mockRestore()
  })
})
