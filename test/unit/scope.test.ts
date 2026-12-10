import { describe, expect, it } from 'vitest'
import { checkScopeRules, getScopePath, isInScope, isTenancyScope, stripBase } from '../../src/runtime/shared'
import type { Tenancy } from '../../src/runtime/shared'

const options = { apexSubdomains: ['www'] }

const tenant: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'acme.example.com', resolver: 'subdomain' }
const pathTenant: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'example.com', resolver: 'path', pathPrefix: '/acme' }
const apex: Tenancy = { state: 'apex', tenantId: null, host: 'example.com', rootDomain: 'example.com' }
const www: Tenancy = { state: 'apex', tenantId: null, host: 'www.example.com', rootDomain: 'example.com', subdomain: 'www' }
const reserved: Tenancy = { state: 'apex', tenantId: null, host: 'admin.example.com', rootDomain: 'example.com', subdomain: 'admin' }
const unknown: Tenancy = { state: 'unknown', tenantId: null, host: 'evil.test', reason: 'no-match' }

describe('isInScope', () => {
  it.each([undefined, null, 'any'])('serves every request with the scope %j', (scope) => {
    for (const tenancy of [tenant, pathTenant, apex, www, reserved, unknown])
      expect(isInScope(scope, tenancy, options)).toBe(true)
  })

  it('serves "tenant" to tenants, however they were found', () => {
    expect(isInScope('tenant', tenant, options)).toBe(true)
    expect(isInScope('tenant', pathTenant, options)).toBe(true)
    for (const tenancy of [apex, www, reserved, unknown])
      expect(isInScope('tenant', tenancy, options)).toBe(false)
  })

  it('serves "apex" to the root domains and their apex subdomains', () => {
    expect(isInScope('apex', apex, options)).toBe(true)
    expect(isInScope('apex', www, options)).toBe(true)
    for (const tenancy of [tenant, pathTenant, reserved, unknown])
      expect(isInScope('apex', tenancy, options)).toBe(false)
  })

  it('serves a reserved subdomain as the apex once it is an apex subdomain', () => {
    expect(isInScope('apex', reserved, { apexSubdomains: ['www', 'admin'] })).toBe(true)
  })

  it.each(['tenants', 'Tenant', '', true, false, 0, {}])('serves no request with the invalid scope %j', (scope) => {
    for (const tenancy of [tenant, apex, unknown])
      expect(isInScope(scope, tenancy, options)).toBe(false)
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

  it('does not warn when the scope is "any" or the redirect is off', () => {
    expect(checkScopeRules({
      '/old': { tenancy: 'any', redirect: '/new' },
      '/kept': { tenancy: 'tenant', redirect: false },
    }).warnings).toEqual([])
  })
})
