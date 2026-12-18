import { describe, expect, it } from 'vitest'
import { getRequestHost, getResolutionHeaders, getTenantById, getUnvariedHeaders, matchHost, resolveOptions, resolveTenant, toPublicTenant } from '../../src/runtime/shared'

const options = resolveOptions({
  rootDomains: ['example.com', 'localhost'],
  tenants: [{ id: 'acme', addresses: [{ subdomain: 'acme' }, { domain: 'acme.io' }, { domain: 'www.acme.io' }] }, 'globex'],
})

describe('resolveTenant', () => {
  describe('subdomain addresses', () => {
    it.each([
      ['acme.example.com', 'acme'],
      ['globex.localhost:3000', 'globex'],
      ['ACME.Example.com.', 'acme'],
    ])('resolves %j to tenant %j', (host, tenant) => {
      expect(resolveTenant(host, options)).toMatchObject({ state: 'tenant', tenantId: tenant, source: 'static' })
    })

    it('reports the normalised host', () => {
      expect(resolveTenant('Acme.Example.com:443', options)).toEqual({
        state: 'tenant',
        tenantId: 'acme',
        host: 'acme.example.com',
        source: 'static', address: { subdomain: 'acme' }, isPrimary: true,
        rootDomain: 'example.com',
        subdomain: 'acme',
      })
    })

    it('names the root domain and the label of each tenant', () => {
      const two = resolveOptions({ rootDomains: ['example.com', 'example.co.uk', 'localhost'], wildcardSubdomains: true })
      expect(resolveTenant('acme.example.com', two)).toMatchObject({ tenantId: 'acme', rootDomain: 'example.com', subdomain: 'acme' })
      expect(resolveTenant('globex.example.co.uk', two)).toMatchObject({ tenantId: 'globex', rootDomain: 'example.co.uk', subdomain: 'globex' })
      expect(resolveTenant('acme.localhost:3000', two)).toMatchObject({ tenantId: 'acme', rootDomain: 'localhost', subdomain: 'acme' })
    })

    it('does not match more than one label below a root domain', () => {
      expect(resolveTenant('eu.acme.example.com', options)).toEqual({ state: 'unknown', tenantId: null, host: 'eu.acme.example.com', reason: 'no-match', rootDomain: 'example.com' })
    })

    it('does not match a domain that only ends with a root domain', () => {
      expect(resolveTenant('acme.notexample.com', options)).toMatchObject({ state: 'unknown' })
      expect(resolveTenant('notexample.com', options)).toMatchObject({ state: 'unknown' })
    })

    it('prefers the longest root domain', () => {
      const nested = resolveOptions({ rootDomains: ['example.com', 'app.example.com'], wildcardSubdomains: true })
      expect(resolveTenant('acme.app.example.com', nested)).toMatchObject({ state: 'tenant', tenantId: 'acme' })
      expect(resolveTenant('app.example.com', nested)).toMatchObject({ state: 'apex', rootDomain: 'app.example.com' })
    })

    it('only accepts known tenants when a tenant list is given', () => {
      const known = resolveOptions({ rootDomains: ['example.com'], tenants: ['acme'] })
      expect(resolveTenant('acme.example.com', known)).toMatchObject({ state: 'tenant', tenantId: 'acme' })
      expect(resolveTenant('blog.example.com', known)).toMatchObject({ state: 'unknown', reason: 'no-match', rootDomain: 'example.com', subdomain: 'blog' })
    })
  })

  describe('apex and reserved subdomains', () => {
    const apex = resolveOptions({ rootDomains: ['example.com'], reservedSubdomains: ['app'], tenants: ['acme'] })

    it('resolves www to the apex by default', () => {
      expect(resolveTenant('www.example.com', resolveOptions({ rootDomains: ['example.com'] })))
        .toEqual({ state: 'apex', tenantId: null, host: 'www.example.com', rootDomain: 'example.com', subdomain: 'www' })
    })

    it('makes www a tenant again with an empty list', () => {
      expect(resolveTenant('www.example.com', resolveOptions({ rootDomains: ['example.com'], apexSubdomains: [], wildcardSubdomains: true })))
        .toMatchObject({ state: 'tenant', tenantId: 'www' })
    })

    it('keeps apex and reserved labels out of the tenant list', () => {
      expect(resolveTenant('www.example.com', apex)).toMatchObject({ state: 'apex', subdomain: 'www' })
      expect(resolveTenant('app.example.com', apex)).toMatchObject({ state: 'reserved', rootDomain: 'example.com', subdomain: 'app' })
      expect(resolveTenant('acme.example.com', apex)).toMatchObject({ state: 'tenant', tenantId: 'acme' })
    })

    it('marks a reserved subdomain, and nothing else, as reserved', () => {
      expect(resolveTenant('app.example.com', apex))
        .toEqual({ state: 'reserved', tenantId: null, host: 'app.example.com', rootDomain: 'example.com', subdomain: 'app' })
      expect(resolveTenant('www.example.com', apex)).not.toHaveProperty('reserved')
      expect(resolveTenant('example.com', apex)).not.toHaveProperty('reserved')
    })

    it('only covers a single label directly under a root domain', () => {
      expect(resolveTenant('www.acme.example.com', apex)).toMatchObject({ state: 'unknown' })
      expect(resolveTenant('www.other.com', apex)).toMatchObject({ state: 'unknown' })
    })

    it('lets an exact domain claim an explicitly removed apex alias', () => {
      const mapped = resolveOptions({ rootDomains: ['example.com'], apexSubdomains: [], tenants: [{ id: 'acme', addresses: [{ domain: 'www.example.com' }] }] })
      expect(resolveTenant('www.example.com', mapped)).toMatchObject({ state: 'tenant', tenantId: 'acme', source: 'static' })
    })
  })

  describe('exact domains', () => {
    it.each([
      ['acme.io', 'acme'],
      ['www.acme.io', 'acme'],
      ['ACME.io:8443', 'acme'],
    ])('resolves %j to tenant %j', (host, tenant) => {
      expect(resolveTenant(host, options)).toMatchObject({ state: 'tenant', tenantId: tenant, source: 'static' })
    })

    it('does not treat object prototype keys as custom domains', () => {
      expect(resolveTenant('constructor', options)).toMatchObject({ state: 'unknown', reason: 'no-match' })
      expect(resolveTenant('tostring', resolveOptions({ tenants: [{ id: 'acme', addresses: [{ domain: 'constructor' }] }] }))).toMatchObject({ state: 'unknown' })
      expect(resolveTenant('constructor', resolveOptions({ tenants: [{ id: 'acme', addresses: [{ domain: 'constructor' }] }] }))).toMatchObject({ tenantId: 'acme' })
    })

    it('maps a root domain to a tenant, ahead of the apex', () => {
      const apexTenant = resolveOptions({ rootDomains: ['example.com'], tenants: [{ id: 'main', addresses: [{ domain: 'example.com' }] }] })
      expect(resolveTenant('example.com', apexTenant)).toMatchObject({ state: 'tenant', tenantId: 'main', source: 'static' })
      // The root domain itself has no label under it.
      expect(resolveTenant('example.com', apexTenant)).toEqual({ state: 'tenant', tenantId: 'main', host: 'example.com', source: 'static', address: { domain: 'example.com' }, isPrimary: true, rootDomain: 'example.com' })
    })

    it('names no root domain for a host outside the root domains', () => {
      expect(resolveTenant('acme.io', options)).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.io', source: 'static', address: { domain: 'acme.io' }, isPrimary: null })
    })

    it('names the root domain alone for a host more than one label below it', () => {
      const deep = resolveOptions({ rootDomains: ['example.com'], tenants: [{ id: 'acme', addresses: [{ domain: 'eu.acme.example.com' }] }] })
      expect(resolveTenant('eu.acme.example.com', deep)).toEqual({ state: 'tenant', tenantId: 'acme', host: 'eu.acme.example.com', source: 'static', address: { domain: 'eu.acme.example.com' }, isPrimary: true, rootDomain: 'example.com' })
    })
  })

  describe('apex', () => {
    it.each([
      ['example.com', 'example.com'],
      ['localhost:3000', 'localhost'],
      ['EXAMPLE.com.', 'example.com'],
    ])('treats %j as the apex of %j', (host, rootDomain) => {
      expect(resolveTenant(host, options)).toEqual({ state: 'apex', tenantId: null, host: rootDomain, rootDomain })
    })
  })

  describe('unknown', () => {
    it.each(['evil.com', '127.0.0.1', '[::1]:3000', 'example.org'])('rejects unrelated host %j', (host) => {
      expect(resolveTenant(host, options)).toMatchObject({ state: 'unknown', tenantId: null, reason: 'no-match' })
    })

    it.each([null, undefined, '', 'example.com/evil', 'a..example.com'])('rejects malformed host %j', (host) => {
      expect(resolveTenant(host, options)).toEqual({ state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' })
    })

    it('treats every host as unknown without configuration', () => {
      expect(resolveTenant('example.com', resolveOptions())).toMatchObject({ state: 'unknown' })
    })
  })
})

describe('getRequestHost', () => {
  const headers = (values: Record<string, string>) => new Headers(values)

  it('reads the Host header by default', () => {
    expect(getRequestHost(headers({ 'host': 'acme.example.com', 'x-forwarded-host': 'evil.com' }), { trustForwardedHost: false }))
      .toBe('acme.example.com')
  })

  it('reads X-Forwarded-Host when trusted', () => {
    expect(getRequestHost(headers({ 'host': 'app.internal:3000', 'x-forwarded-host': 'acme.example.com' }), { trustForwardedHost: true }))
      .toBe('acme.example.com')
  })

  it('takes the last entry of a list, which the nearest proxy added', () => {
    expect(getRequestHost(headers({ 'host': 'app.internal', 'x-forwarded-host': 'evil.com, acme.example.com' }), { trustForwardedHost: true }))
      .toBe('acme.example.com')
    expect(getRequestHost(headers({ 'host': 'app.internal', 'x-forwarded-host': 'acme.example.com, ' }), { trustForwardedHost: true })).toBeNull()
  })

  it('falls back to Host without X-Forwarded-Host', () => {
    expect(getRequestHost(headers({ host: 'acme.example.com' }), { trustForwardedHost: true })).toBe('acme.example.com')
    expect(getRequestHost(headers({ 'host': 'acme.example.com', 'x-forwarded-host': ' , ' }), { trustForwardedHost: true })).toBeNull()
  })

  it('returns null without a host', () => {
    expect(getRequestHost(headers({}), { trustForwardedHost: true })).toBeNull()
  })
})

describe('getResolutionHeaders', () => {
  it('is the host alone by default', () => {
    expect(getResolutionHeaders(resolveOptions())).toEqual(['host'])
  })

  it('adds X-Forwarded-Host when it is trusted', () => {
    expect(getResolutionHeaders(resolveOptions({ trustForwardedHost: true }))).toEqual(['host', 'x-forwarded-host'])
  })
})

describe('matchHost', () => {
  const { rootDomains } = resolveOptions({ rootDomains: ['example.com', 'app.example.com'] })

  it('finds the subdomain under a root domain', () => {
    expect(matchHost('acme.example.com', rootDomains)).toEqual({ host: 'acme.example.com', rootDomain: 'example.com', subdomain: 'acme' })
    expect(matchHost('acme.app.example.com', rootDomains)).toEqual({ host: 'acme.app.example.com', rootDomain: 'app.example.com', subdomain: 'acme' })
  })

  it('has no subdomain on a root domain', () => {
    expect(matchHost('example.com', rootDomains)).toEqual({ host: 'example.com', rootDomain: 'example.com', subdomain: null })
    expect(matchHost('app.example.com', rootDomains)).toEqual({ host: 'app.example.com', rootDomain: 'app.example.com', subdomain: null })
  })

  it('has no subdomain for a deeper host', () => {
    expect(matchHost('eu.acme.example.com', rootDomains)).toEqual({ host: 'eu.acme.example.com', rootDomain: 'example.com', subdomain: null })
  })

  it('matches nothing outside the root domains', () => {
    expect(matchHost('acme.io', rootDomains)).toEqual({ host: 'acme.io', rootDomain: null, subdomain: null })
    expect(matchHost('notexample.com', rootDomains)).toEqual({ host: 'notexample.com', rootDomain: null, subdomain: null })
  })
})

describe('getUnvariedHeaders', () => {
  it('is empty when the cache varies by every header the tenant is resolved from', () => {
    expect(getUnvariedHeaders(resolveOptions(), ['host'])).toEqual([])
    expect(getUnvariedHeaders(resolveOptions(), ['host', 'x-forwarded-host'])).toEqual([])
  })

  it('requires scheme variation only when the proxy scheme is trusted', () => {
    const options = resolveOptions({ trustForwardedProto: true })
    expect(getUnvariedHeaders(options, ['host'])).toEqual(['x-forwarded-proto'])
    expect(getUnvariedHeaders(options, ['host', 'x-forwarded-proto'])).toEqual([])
  })

  it('lists the headers the cache does not vary by', () => {
    const options = resolveOptions({ trustForwardedHost: true })
    expect(getUnvariedHeaders(options, ['host'])).toEqual(['x-forwarded-host'])
  })
})

describe('getTenantById', () => {
  const acme = { id: 'acme', public: { name: 'Acme', theme: { color: 'red' } }, private: { secret: 's3cr3t' } }
  const withData = resolveOptions({ rootDomains: ['example.com'], tenants: [acme] })

  it('returns the tenant with its data', () => {
    expect(getTenantById('acme', withData)).toEqual({ ...acme, primary: { subdomain: 'acme' } })
  })

  it('returns null for an unlisted ID', () => {
    expect(getTenantById('globex', withData)).toBeNull()
  })

  it('shares one frozen tenant between requests', () => {
    const tenant = getTenantById('acme', withData)!
    expect(getTenantById('acme', withData)).toBe(tenant)
    expect(Object.isFrozen(tenant)).toBe(true)
    expect(Object.isFrozen(tenant.public)).toBe(true)
    expect(Object.isFrozen(tenant.private)).toBe(true)
    expect(Object.isFrozen((tenant.public as { theme: object }).theme)).toBe(true)
  })

  it('does not freeze the options it was given', () => {
    getTenantById('acme', withData)
    expect(Object.isFrozen(withData.tenants![0])).toBe(false)
  })

  it('does not treat object prototype keys as tenants', () => {
    const known = resolveOptions({ rootDomains: ['example.com'], tenants: ['acme'] })
    expect(resolveTenant('constructor.example.com', known)).toMatchObject({ state: 'unknown' })
    expect(resolveTenant('__proto__.example.com', known)).toMatchObject({ state: 'unknown' })
  })
})

describe('toPublicTenant', () => {
  it('keeps only the id and the public data', () => {
    const tenant = getTenantById('acme', resolveOptions({
      rootDomains: ['example.com'],
      tenants: [{ id: 'acme', public: { name: 'Acme' }, private: { secret: 's3cr3t' }, site: { name: 'Acme' } }],
    }))!
    const publicTenant = toPublicTenant(tenant)
    expect(publicTenant).toEqual({ id: 'acme', public: { name: 'Acme' } })
    // A copy, so the app can make it reactive.
    expect(Object.isFrozen(publicTenant.public)).toBe(false)
  })
})
