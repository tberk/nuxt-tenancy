import { describe, expect, it } from 'vitest'
import { getRequestHost, getResolutionHeaders, getTenantById, getUnvariedHeaders, matchHost, resolveOptions, resolveTenant, runResolver, toPublicTenant } from '../../src/runtime/shared'

const options = resolveOptions({
  rootDomains: ['example.com', 'localhost'],
  customDomains: { 'acme.io': 'acme', 'www.acme.io': 'acme' },
})

describe('resolveTenant', () => {
  describe('subdomain resolver', () => {
    it.each([
      ['acme.example.com', 'acme'],
      ['globex.localhost:3000', 'globex'],
      ['ACME.Example.com.', 'acme'],
    ])('resolves %j to tenant %j', (host, tenant) => {
      expect(resolveTenant(host, options)).toMatchObject({ state: 'tenant', tenantId: tenant, resolver: 'subdomain' })
    })

    it('reports the normalised host', () => {
      expect(resolveTenant('Acme.Example.com:443', options)).toEqual({
        state: 'tenant',
        tenantId: 'acme',
        host: 'acme.example.com',
        resolver: 'subdomain',
        rootDomain: 'example.com',
        subdomain: 'acme',
      })
    })

    it('names the root domain and the label of each tenant', () => {
      const two = resolveOptions({ rootDomains: ['example.com', 'example.co.uk', 'localhost'] })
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
      const nested = resolveOptions({ rootDomains: ['example.com', 'app.example.com'] })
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
    const apex = resolveOptions({ rootDomains: ['example.com'], reservedSubdomains: ['app'], resolvers: ['customDomain', 'subdomain', 'path'], tenants: ['acme', 'www', 'app'] })

    it('resolves www to the apex by default', () => {
      expect(resolveTenant('www.example.com', resolveOptions({ rootDomains: ['example.com'] })))
        .toEqual({ state: 'apex', tenantId: null, host: 'www.example.com', rootDomain: 'example.com', subdomain: 'www' })
    })

    it('makes www a tenant again with an empty list', () => {
      expect(resolveTenant('www.example.com', resolveOptions({ rootDomains: ['example.com'], apexSubdomains: [] })))
        .toMatchObject({ state: 'tenant', tenantId: 'www' })
    })

    it('never takes them as tenants, even when listed in tenants', () => {
      expect(resolveTenant('www.example.com', apex)).toMatchObject({ state: 'apex', subdomain: 'www' })
      expect(resolveTenant('app.example.com', apex)).toMatchObject({ state: 'apex', rootDomain: 'example.com', subdomain: 'app' })
      expect(resolveTenant('acme.example.com', apex)).toMatchObject({ state: 'tenant', tenantId: 'acme' })
    })

    it('marks a reserved subdomain, and nothing else, as reserved', () => {
      expect(resolveTenant('app.example.com', apex))
        .toEqual({ state: 'apex', tenantId: null, host: 'app.example.com', rootDomain: 'example.com', subdomain: 'app', reserved: true })
      expect(resolveTenant('www.example.com', apex)).not.toHaveProperty('reserved')
      expect(resolveTenant('example.com', apex)).not.toHaveProperty('reserved')
    })

    it('only covers a single label directly under a root domain', () => {
      expect(resolveTenant('www.acme.example.com', apex)).toMatchObject({ state: 'unknown' })
      expect(resolveTenant('www.other.com', apex)).toMatchObject({ state: 'unknown' })
    })

    it('lets a custom domain map them to a tenant', () => {
      const mapped = resolveOptions({ rootDomains: ['example.com'], customDomains: { 'www.example.com': 'acme' } })
      expect(resolveTenant('www.example.com', mapped)).toMatchObject({ state: 'tenant', tenantId: 'acme', resolver: 'customDomain' })
    })

    it('takes path tenants on www but not on a reserved subdomain', () => {
      expect(resolveTenant('www.example.com', apex, { path: 'acme' })).toMatchObject({ state: 'tenant', tenantId: 'acme', resolver: 'path', pathPrefix: '/acme' })
      expect(resolveTenant('app.example.com', apex, { path: 'acme' })).toMatchObject({ state: 'apex', subdomain: 'app' })
    })
  })

  describe('customDomain resolver', () => {
    it.each([
      ['acme.io', 'acme'],
      ['www.acme.io', 'acme'],
      ['ACME.io:8443', 'acme'],
    ])('resolves %j to tenant %j', (host, tenant) => {
      expect(resolveTenant(host, options)).toMatchObject({ state: 'tenant', tenantId: tenant, resolver: 'customDomain' })
    })

    it('does not treat object prototype keys as custom domains', () => {
      expect(resolveTenant('constructor', options)).toMatchObject({ state: 'unknown', reason: 'no-match' })
      expect(resolveTenant('tostring', resolveOptions({ customDomains: { constructor: 'acme' } }))).toMatchObject({ state: 'unknown' })
      expect(resolveTenant('constructor', resolveOptions({ customDomains: { constructor: 'acme' } }))).toMatchObject({ tenantId: 'acme' })
    })

    it('maps a root domain to a tenant, ahead of the apex', () => {
      const apexTenant = resolveOptions({ rootDomains: ['example.com'], customDomains: { 'example.com': 'main' } })
      expect(resolveTenant('example.com', apexTenant)).toMatchObject({ state: 'tenant', tenantId: 'main', resolver: 'customDomain' })
      // The root domain itself has no label under it.
      expect(resolveTenant('example.com', apexTenant)).toEqual({ state: 'tenant', tenantId: 'main', host: 'example.com', resolver: 'customDomain', rootDomain: 'example.com' })
    })

    it('names no root domain for a host outside the root domains', () => {
      expect(resolveTenant('acme.io', options)).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.io', resolver: 'customDomain' })
    })

    it('names the root domain alone for a host more than one label below it', () => {
      const deep = resolveOptions({ rootDomains: ['example.com'], customDomains: { 'eu.acme.example.com': 'acme' } })
      expect(resolveTenant('eu.acme.example.com', deep)).toEqual({ state: 'tenant', tenantId: 'acme', host: 'eu.acme.example.com', resolver: 'customDomain', rootDomain: 'example.com' })
    })
  })

  describe('header resolver', () => {
    const withHeader = resolveOptions({ rootDomains: ['example.com'], resolvers: ['header', 'subdomain'] })

    it('resolves the tenant id from the header', () => {
      expect(resolveTenant('app.internal', withHeader, { header: 'acme' })).toEqual({
        state: 'tenant',
        tenantId: 'acme',
        host: 'app.internal',
        resolver: 'header',
      })
    })

    it('runs in the configured order', () => {
      expect(resolveTenant('globex.example.com', withHeader, { header: 'acme' })).toMatchObject({ tenantId: 'acme', resolver: 'header' })
      expect(resolveTenant('globex.example.com', withHeader)).toMatchObject({ tenantId: 'globex', resolver: 'subdomain' })
    })

    it('trims the header and keeps the case of the id', () => {
      expect(resolveTenant('example.com', withHeader, { header: ' Acme_EU.1 ' })).toMatchObject({ tenantId: 'Acme_EU.1' })
    })

    it.each(['', ' ', '-acme', 'acme corp', 'acme/evil', 'é', 'a'.repeat(129)])('ignores the header value %j', (header) => {
      expect(resolveTenant('example.com', withHeader, { header })).toMatchObject({ state: 'apex' })
    })

    it('is ignored unless listed in resolvers', () => {
      expect(resolveTenant('example.com', options, { header: 'acme' })).toMatchObject({ state: 'apex' })
    })

    it('only accepts known tenants when a tenant list is given', () => {
      const known = resolveOptions({ resolvers: ['header'], tenants: ['acme'] })
      expect(runResolver('header', 'example.com', known, { header: 'acme' })).toBe('acme')
      expect(runResolver('header', 'example.com', known, { header: 'initech' })).toBeNull()
      expect(runResolver('header', 'example.com', known, { header: 'constructor' })).toBeNull()
    })

    it('still needs a well-formed host', () => {
      expect(resolveTenant('bad host', withHeader, { header: 'acme' })).toMatchObject({ state: 'unknown', reason: 'malformed-host' })
    })
  })

  describe('lookup resolver', () => {
    it('is skipped by the synchronous resolution', () => {
      const withLookup = resolveOptions({ rootDomains: ['example.com'], resolvers: ['lookup', 'subdomain'] })
      expect(resolveTenant('acme.example.com', withLookup)).toMatchObject({ tenantId: 'acme', resolver: 'subdomain' })
    })
  })

  describe('resolver order', () => {
    const overlap = { rootDomains: ['example.com'], customDomains: { 'acme.example.com': 'acme-custom' } }

    it('tries customDomain before subdomain by default', () => {
      expect(resolveTenant('acme.example.com', resolveOptions(overlap)))
        .toMatchObject({ tenantId: 'acme-custom', resolver: 'customDomain' })
    })

    it('follows the configured order', () => {
      expect(resolveTenant('acme.example.com', resolveOptions({ ...overlap, resolvers: ['subdomain', 'customDomain'] })))
        .toMatchObject({ tenantId: 'acme', resolver: 'subdomain' })
    })

    it('skips resolvers that are not listed', () => {
      const subdomainOnly = resolveOptions({ ...overlap, resolvers: ['subdomain'] })
      expect(resolveTenant('acme.example.com', subdomainOnly)).toMatchObject({ tenantId: 'acme', resolver: 'subdomain' })

      const customOnly = resolveOptions({ ...overlap, resolvers: ['customDomain'] })
      expect(resolveTenant('globex.example.com', customOnly)).toMatchObject({ state: 'unknown' })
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
    expect(getRequestHost(headers({ 'host': 'app.internal', 'x-forwarded-host': 'acme.example.com, ' }), { trustForwardedHost: true }))
      .toBe('acme.example.com')
  })

  it('falls back to Host without X-Forwarded-Host', () => {
    expect(getRequestHost(headers({ host: 'acme.example.com' }), { trustForwardedHost: true })).toBe('acme.example.com')
    expect(getRequestHost(headers({ 'host': 'acme.example.com', 'x-forwarded-host': ' , ' }), { trustForwardedHost: true })).toBe('acme.example.com')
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

  it('adds the tenant header when the header resolver is on', () => {
    expect(getResolutionHeaders(resolveOptions({ resolvers: ['header'], tenantHeader: 'X-Acme-Tenant' }))).toEqual(['host', 'x-acme-tenant'])
    expect(getResolutionHeaders(resolveOptions({ tenantHeader: 'X-Acme-Tenant' }))).toEqual(['host'])
  })
})

describe('matchHost', () => {
  const { rootDomains } = resolveOptions({ rootDomains: ['example.com', 'app.example.com'] })

  it('finds the subdomain under a root domain', () => {
    expect(matchHost('acme.example.com', rootDomains)).toEqual({ rootDomain: 'example.com', subdomain: 'acme', path: null })
    expect(matchHost('acme.app.example.com', rootDomains)).toEqual({ rootDomain: 'app.example.com', subdomain: 'acme', path: null })
  })

  it('has no subdomain on a root domain', () => {
    expect(matchHost('example.com', rootDomains)).toEqual({ rootDomain: 'example.com', subdomain: null, path: null })
    expect(matchHost('app.example.com', rootDomains)).toEqual({ rootDomain: 'app.example.com', subdomain: null, path: null })
  })

  it('has no subdomain for a deeper host', () => {
    expect(matchHost('eu.acme.example.com', rootDomains)).toEqual({ rootDomain: 'example.com', subdomain: null, path: null })
  })

  it('matches nothing outside the root domains', () => {
    expect(matchHost('acme.io', rootDomains)).toEqual({ rootDomain: null, subdomain: null, path: null })
    expect(matchHost('notexample.com', rootDomains)).toEqual({ rootDomain: null, subdomain: null, path: null })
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
    const options = resolveOptions({ trustForwardedHost: true, resolvers: ['header'] })
    expect(getUnvariedHeaders(options, ['host'])).toEqual(['x-forwarded-host', 'x-tenant-id'])
  })
})

describe('getTenantById', () => {
  const acme = { id: 'acme', public: { name: 'Acme', theme: { color: 'red' } }, private: { secret: 's3cr3t' } }
  const withData = resolveOptions({ tenants: [acme] })

  it('returns the tenant with its data', () => {
    expect(getTenantById('acme', withData)).toEqual(acme)
  })

  it('returns a tenant with no data for an id that is not listed', () => {
    expect(getTenantById('globex', withData)).toEqual({ id: 'globex', public: {}, private: {} })
    expect(getTenantById('globex', options)).toEqual({ id: 'globex', public: {}, private: {} })
  })

  it('shares one frozen tenant between requests', () => {
    const tenant = getTenantById('acme', withData)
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
      tenants: [{ id: 'acme', public: { name: 'Acme' }, private: { secret: 's3cr3t' }, site: { name: 'Acme' } }],
    }))
    const publicTenant = toPublicTenant(tenant)
    expect(publicTenant).toEqual({ id: 'acme', public: { name: 'Acme' } })
    // A copy, so the app can make it reactive.
    expect(Object.isFrozen(publicTenant.public)).toBe(false)
  })
})
