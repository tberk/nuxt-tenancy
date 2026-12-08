import { describe, expect, it } from 'vitest'
import { getTenantById, resolveOptions, resolveTenant, toPublicTenant } from '../../src/runtime/shared'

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
      expect(resolveTenant(host, options)).toMatchObject({ state: 'tenant', tenant, resolver: 'subdomain' })
    })

    it('reports the normalised host', () => {
      expect(resolveTenant('Acme.Example.com:443', options)).toEqual({
        state: 'tenant',
        tenant: 'acme',
        host: 'acme.example.com',
        resolver: 'subdomain',
      })
    })

    it('does not match more than one label below a root domain', () => {
      expect(resolveTenant('eu.acme.example.com', options)).toMatchObject({ state: 'unknown', reason: 'no-match' })
    })

    it('does not match a domain that only ends with a root domain', () => {
      expect(resolveTenant('acme.notexample.com', options)).toMatchObject({ state: 'unknown' })
      expect(resolveTenant('notexample.com', options)).toMatchObject({ state: 'unknown' })
    })

    it('prefers the longest root domain', () => {
      const nested = resolveOptions({ rootDomains: ['example.com', 'app.example.com'] })
      expect(resolveTenant('acme.app.example.com', nested)).toMatchObject({ state: 'tenant', tenant: 'acme' })
      expect(resolveTenant('app.example.com', nested)).toMatchObject({ state: 'apex', rootDomain: 'app.example.com' })
    })

    it('only accepts known tenants when a tenant list is given', () => {
      const known = resolveOptions({ rootDomains: ['example.com'], tenants: ['acme'] })
      expect(resolveTenant('acme.example.com', known)).toMatchObject({ state: 'tenant', tenant: 'acme' })
      expect(resolveTenant('www.example.com', known)).toMatchObject({ state: 'unknown', reason: 'no-match' })
    })
  })

  describe('customDomain resolver', () => {
    it.each([
      ['acme.io', 'acme'],
      ['www.acme.io', 'acme'],
      ['ACME.io:8443', 'acme'],
    ])('resolves %j to tenant %j', (host, tenant) => {
      expect(resolveTenant(host, options)).toMatchObject({ state: 'tenant', tenant, resolver: 'customDomain' })
    })

    it('does not treat object prototype keys as custom domains', () => {
      expect(resolveTenant('constructor', options)).toMatchObject({ state: 'unknown', reason: 'no-match' })
      expect(resolveTenant('tostring', resolveOptions({ customDomains: { constructor: 'acme' } }))).toMatchObject({ state: 'unknown' })
      expect(resolveTenant('constructor', resolveOptions({ customDomains: { constructor: 'acme' } }))).toMatchObject({ tenant: 'acme' })
    })

    it('maps a root domain to a tenant, ahead of the apex', () => {
      const apexTenant = resolveOptions({ rootDomains: ['example.com'], customDomains: { 'example.com': 'main' } })
      expect(resolveTenant('example.com', apexTenant)).toMatchObject({ state: 'tenant', tenant: 'main', resolver: 'customDomain' })
    })
  })

  describe('resolver order', () => {
    const overlap = { rootDomains: ['example.com'], customDomains: { 'acme.example.com': 'acme-custom' } }

    it('tries customDomain before subdomain by default', () => {
      expect(resolveTenant('acme.example.com', resolveOptions(overlap)))
        .toMatchObject({ tenant: 'acme-custom', resolver: 'customDomain' })
    })

    it('follows the configured order', () => {
      expect(resolveTenant('acme.example.com', resolveOptions({ ...overlap, resolvers: ['subdomain', 'customDomain'] })))
        .toMatchObject({ tenant: 'acme', resolver: 'subdomain' })
    })

    it('skips resolvers that are not listed', () => {
      const subdomainOnly = resolveOptions({ ...overlap, resolvers: ['subdomain'] })
      expect(resolveTenant('acme.example.com', subdomainOnly)).toMatchObject({ tenant: 'acme', resolver: 'subdomain' })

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
      expect(resolveTenant(host, options)).toEqual({ state: 'apex', tenant: null, host: rootDomain, rootDomain })
    })
  })

  describe('unknown', () => {
    it.each(['evil.com', '127.0.0.1', '[::1]:3000', 'example.org'])('rejects unrelated host %j', (host) => {
      expect(resolveTenant(host, options)).toMatchObject({ state: 'unknown', tenant: null, reason: 'no-match' })
    })

    it.each([null, undefined, '', 'example.com/evil', 'a..example.com'])('rejects malformed host %j', (host) => {
      expect(resolveTenant(host, options)).toEqual({ state: 'unknown', tenant: null, host: null, reason: 'malformed-host' })
    })

    it('treats every host as unknown without configuration', () => {
      expect(resolveTenant('example.com', resolveOptions())).toMatchObject({ state: 'unknown' })
    })
  })
})

describe('getTenantById', () => {
  const withData = resolveOptions({
    tenants: [{ id: 'acme', public: { name: 'Acme', theme: { color: 'red' } }, secret: 's3cr3t' } as never],
  })

  it('returns the tenant with its data', () => {
    expect(getTenantById('acme', withData)).toEqual({ id: 'acme', public: { name: 'Acme', theme: { color: 'red' } }, secret: 's3cr3t' })
  })

  it('returns a tenant with no data for an id that is not listed', () => {
    expect(getTenantById('globex', withData)).toEqual({ id: 'globex', public: {} })
    expect(getTenantById('globex', options)).toEqual({ id: 'globex', public: {} })
  })

  it('shares one frozen tenant between requests', () => {
    const tenant = getTenantById('acme', withData)
    expect(getTenantById('acme', withData)).toBe(tenant)
    expect(Object.isFrozen(tenant)).toBe(true)
    expect(Object.isFrozen(tenant.public)).toBe(true)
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
      tenants: [{ id: 'acme', public: { name: 'Acme' }, secret: 's3cr3t' } as never],
    }))
    const publicTenant = toPublicTenant(tenant)
    expect(publicTenant).toEqual({ id: 'acme', public: { name: 'Acme' } })
    // A copy, so the app can make it reactive.
    expect(Object.isFrozen(publicTenant.public)).toBe(false)
  })
})
