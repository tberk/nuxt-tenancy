import { describe, expect, it, vi } from 'vitest'
import { getCacheHeaders, getOptionWarnings, getPathSegment, getUnvariedHeaders, joinPath, PATH_TENANT_HEADER, prefixLocation, resolveOptions, resolveTenant, stripPathPrefix } from '../../src/runtime/shared'
import { varyCacheRulesByHost } from '../../src/cache'
import { createTenantLookup } from '../../src/runtime/server/lookup'

const options = resolveOptions({
  rootDomains: ['example.com', 'localhost'],
  resolvers: ['customDomain', 'subdomain', 'path'],
  tenants: [{ id: 'acme', addresses: [{ subdomain: 'acme' }, { domain: 'acme.io' }] }, 'globex'],
})

describe('getPathSegment', () => {
  it('takes the first segment of a path', () => {
    expect(getPathSegment('/acme')).toBe('acme')
    expect(getPathSegment('/acme/')).toBe('acme')
    expect(getPathSegment('/acme/pricing/plans')).toBe('acme')
    expect(getPathSegment('/team-1/x')).toBe('team-1')
  })

  it.each([
    ['the root', '/'],
    ['an empty path', ''],
    ['a path without a leading slash', 'acme/pricing'],
    ['an empty first segment', '//acme/pricing'],
    ['build assets', '/_nuxt/entry.js'],
    ['the tenancy endpoint', '/__tenancy'],
    ['a file', '/favicon.ico'],
    ['uppercase letters', '/Acme/pricing'],
    ['an encoded segment', '/ac%6de/pricing'],
    ['a leading hyphen', '/-acme/pricing'],
    ['a segment longer than a label', `/${'a'.repeat(64)}/pricing`],
  ])('has none for %s', (_name, path) => {
    expect(getPathSegment(path)).toBeNull()
  })

  it.each([
    '/acme/../globex/secret',
    '/acme/./secret',
    '/acme/..',
    '/acme/%2e%2e/globex',
    '/acme/%2E%2e/globex',
    '/acme/.%2e/globex',
    '/acme/%2e/secret',
  ])('has none for the dot segments in %s', (path) => {
    expect(getPathSegment(path)).toBeNull()
  })

  it('allows dots inside a segment', () => {
    expect(getPathSegment('/acme/file.txt')).toBe('acme')
    expect(getPathSegment('/acme/.well-known/x')).toBe('acme')
    expect(getPathSegment('/acme/a..b')).toBe('acme')
  })
})

describe('stripPathPrefix', () => {
  it('removes the prefix', () => {
    expect(stripPathPrefix('/acme/pricing', '/acme')).toBe('/pricing')
    expect(stripPathPrefix('/acme/', '/acme')).toBe('/')
    expect(stripPathPrefix('/acme', '/acme')).toBe('/')
    expect(stripPathPrefix('/acme/acme/x', '/acme')).toBe('/acme/x')
  })
})

describe('joinPath', () => {
  it('joins a base URL and a path', () => {
    expect(joinPath('/', '/acme')).toBe('/acme')
    expect(joinPath('/app/', '/acme')).toBe('/app/acme')
    expect(joinPath('/app', 'acme/')).toBe('/app/acme')
    expect(joinPath('/', '/')).toBe('/')
    expect(joinPath('/app/', '/')).toBe('/app')
  })
})

describe('prefixLocation', () => {
  it('adds the prefix to a path of the app', () => {
    expect(prefixLocation('/login', '/acme')).toBe('/acme/login')
    expect(prefixLocation('/', '/acme')).toBe('/acme/')
    expect(prefixLocation('/login?next=/x#top', '/acme')).toBe('/acme/login?next=/x#top')
  })

  it('adds the prefix after the base URL', () => {
    expect(prefixLocation('/app/login', '/acme', '/app/')).toBe('/app/acme/login')
    expect(prefixLocation('/app', '/acme', '/app/')).toBe('/app/acme')
    expect(prefixLocation('/app?x=1', '/acme', '/app/')).toBe('/app/acme?x=1')
    // Outside the base URL, so not a path of the app.
    expect(prefixLocation('/other/login', '/acme', '/app/')).toBe('/other/login')
    expect(prefixLocation('/application', '/acme', '/app/')).toBe('/application')
  })

  it('leaves a path that has the prefix as it is', () => {
    expect(prefixLocation('/acme/login', '/acme')).toBe('/acme/login')
    expect(prefixLocation('/acme', '/acme')).toBe('/acme')
    expect(prefixLocation('/acme?x=1', '/acme')).toBe('/acme?x=1')
    expect(prefixLocation('/app/acme/login', '/acme', '/app/')).toBe('/app/acme/login')
    // Another path that only starts like the prefix.
    expect(prefixLocation('/acme-inc', '/acme')).toBe('/acme/acme-inc')
  })

  it.each([
    'https://example.org/login',
    '//example.org/login',
    '/\\example.org/login',
    'login',
    '../login',
    '',
  ])('leaves %s as it is', (location) => {
    expect(prefixLocation(location, '/acme')).toBe(location)
  })
})

describe('path resolver', () => {
  it('resolves a tenant from the path on a root domain', () => {
    expect(resolveTenant('example.com', options, { path: 'acme' })).toEqual({ state: 'tenant', tenantId: 'acme', host: 'example.com', resolver: 'path', rootDomain: 'example.com', pathPrefix: '/acme' })
    expect(resolveTenant('localhost:3000', options, { path: 'globex' })).toMatchObject({ tenantId: 'globex', pathPrefix: '/globex' })
  })

  it('leaves the apex for a segment that is no tenant', () => {
    expect(resolveTenant('example.com', options, { path: 'pricing' })).toMatchObject({ state: 'apex' })
    expect(resolveTenant('example.com', options, { path: null })).toMatchObject({ state: 'apex' })
    expect(resolveTenant('example.com', options)).toMatchObject({ state: 'apex' })
    expect(resolveTenant('example.com', options, { path: 'constructor' })).toMatchObject({ state: 'apex' })
  })

  it('does not match outside the root domains', () => {
    expect(resolveTenant('evil.test', options, { path: 'acme' })).toMatchObject({ state: 'unknown' })
    expect(resolveTenant('eu.acme.example.com', options, { path: 'acme' })).toMatchObject({ state: 'unknown' })
  })

  it('comes after resolvers listed before it', () => {
    expect(resolveTenant('globex.example.com', options, { path: 'acme' })).toMatchObject({ tenantId: 'globex', resolver: 'subdomain' })
    expect(resolveTenant('acme.io', options, { path: 'globex' })).toMatchObject({ tenantId: 'acme', resolver: 'customDomain' })
  })

  it('never matches without a tenants list, which the lookup resolver stands in for', () => {
    const open = resolveOptions({ rootDomains: ['example.com'], resolvers: ['path'] })
    expect(resolveTenant('example.com', open, { path: 'acme' })).toMatchObject({ state: 'apex' })
  })

  it('warns without root domains', () => {
    expect(getOptionWarnings(resolveOptions({ resolvers: ['path'], tenants: [{ id: 'acme', addresses: [{ domain: 'acme.test' }] }] }))).toContainEqual(expect.stringContaining('"path" resolver is enabled but "rootDomains" is empty'))
  })

  it('warns about tenant ids that are no path segments', () => {
    const warnings = getOptionWarnings(resolveOptions({ rootDomains: ['example.com'], resolvers: ['path'], tenants: ['acme', { id: 'Big_Co', addresses: [{ domain: 'big.test' }] }] }))
    expect(warnings).toContainEqual(expect.stringMatching(/not valid path segments.*Big_Co/))
    expect(warnings.join()).not.toContain('subdomains')
  })
})

describe('cache headers', () => {
  it('adds the internal header with the path resolver', () => {
    expect(getCacheHeaders(options)).toEqual(['host', PATH_TENANT_HEADER])
    expect(getCacheHeaders(resolveOptions({ rootDomains: ['example.com'] }))).toEqual(['host'])
  })

  it('reports the internal header when cached rules were built without it', () => {
    expect(getUnvariedHeaders(options, ['host'])).toEqual([PATH_TENANT_HEADER])
    expect(getUnvariedHeaders(options, ['host', PATH_TENANT_HEADER])).toEqual([])
  })

  it('varies cached rules by the internal header without naming it in Vary', () => {
    const rules = { '/cached': { swr: 60 } as Record<string, unknown> }
    varyCacheRulesByHost(rules, { headers: getCacheHeaders(options), varyHeader: true, internalHeaders: [PATH_TENANT_HEADER] })
    expect(rules['/cached']).toMatchObject({ cache: { varies: ['host', PATH_TENANT_HEADER] }, headers: { vary: 'host' } })
  })
})

describe('lookup resolver for paths', () => {
  const event = { context: {} } as never

  it('caches a path apart from its host', async () => {
    const resolve = vi.fn((_host: string, _event: unknown, match: { path: string | null }) => match.path === 'acme' ? 'acme' : null)
    const { lookup } = createTenantLookup({ resolve })
    const host = { rootDomain: 'example.com', subdomain: null, path: null }
    expect(await lookup('example.com', event, host)).toBeNull()
    expect(await lookup('example.com', event, { ...host, path: 'acme' })).toBe('acme')
    expect(await lookup('example.com', event, { ...host, path: 'globex' })).toBeNull()
    expect(await lookup('example.com', event, host)).toBeNull()
    expect(await lookup('example.com', event, { ...host, path: 'acme' })).toBe('acme')
    expect(resolve).toHaveBeenCalledTimes(3)
  })

  it('keeps the same path on two hosts apart', async () => {
    const resolve = vi.fn((host: string, _event: unknown, match: { path: string | null }) => `${host}:${match.path}`)
    const { lookup } = createTenantLookup({ resolve })
    expect(await lookup('a.com', event, { rootDomain: 'a.com', subdomain: null, path: 'acme' })).toBe('a.com:acme')
    expect(await lookup('b.com', event, { rootDomain: 'b.com', subdomain: null, path: 'acme' })).toBe('b.com:acme')
  })
})
