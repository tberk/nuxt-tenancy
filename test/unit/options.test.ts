import { describe, expect, it } from 'vitest'
import { getOptionWarnings, resolveOptions, TenancyConfigError } from '../../src/runtime/shared'

describe('resolveOptions', () => {
  it('applies defaults', () => {
    expect(resolveOptions()).toEqual({
      rootDomains: [],
      resolvers: ['customDomain', 'subdomain'],
      wildcardSubdomains: false,
      index: { byId: new Map(), byHost: new Map(), list: null },
      tenants: null,
      ignorePaths: [],
      unknownHost: '404',
      tenantHeader: 'x-tenant-id',
      trustForwardedHost: false,
      trustForwardedProto: false,
      siteConfig: true,
      apexSubdomains: ['www'],
      reservedSubdomains: [],
      redirectToPrimaryHost: false,
    })
  })

  it('normalises roots and deduplicates paths and resolvers', () => {
    expect(resolveOptions({
      rootDomains: ['Example.COM.', 'localhost'],
      resolvers: ['subdomain', 'subdomain'],
      ignorePaths: ['/healthz', '/healthz'],
    })).toMatchObject({
      rootDomains: ['example.com', 'localhost'],
      resolvers: ['subdomain'],
      ignorePaths: ['/healthz'],
    })
  })

  it('normalises apex and reserved subdomains', () => {
    const resolved = resolveOptions({ apexSubdomains: ['WWW'], reservedSubdomains: ['app', 'Admin'] })
    expect(resolved.apexSubdomains).toEqual(['www'])
    expect(resolved.reservedSubdomains).toEqual(['app', 'admin'])
    expect(resolveOptions({ apexSubdomains: [] }).apexSubdomains).toEqual([])
  })

  it.each([
    [{ apexSubdomains: ['www.eu'] }, /single subdomain label/],
    [{ apexSubdomains: ['WWW', 'www'] }, /www.*apexSubdomains\[0\].*apexSubdomains\[1\]/],
    [{ reservedSubdomains: ['Admin', 'admin'] }, /admin.*reservedSubdomains\[0\].*reservedSubdomains\[1\]/],
    [{ reservedSubdomains: [''] }, /single subdomain label/],
    [{ reservedSubdomains: 'app' }, /must be a list/],
    [{ apexSubdomains: ['www'], reservedSubdomains: ['www'] }, /both list: www/],
    [{ trustForwardedProto: 'yes' }, /trustForwardedProto/],
    [{ redirectToPrimaryHost: 'yes' }, /"redirectToPrimaryHost" must be true, false or one of 301, 302, 307, 308/],
    [{ redirectToPrimaryHost: 303 }, /"redirectToPrimaryHost" must be true, false or one of/],
  ])('rejects %j', (options, message) => {
    expect(() => resolveOptions(options as never)).toThrow(message)
  })

  it('lowercases the tenant header', () => {
    expect(resolveOptions({ tenantHeader: ' X-Acme-Tenant ' }).tenantHeader).toBe('x-acme-tenant')
  })

  it('keeps siteConfig, and rejects a value that is not a boolean', () => {
    expect(resolveOptions({ siteConfig: false }).siteConfig).toBe(false)
    expect(() => resolveOptions({ siteConfig: 'no' as never })).toThrow(TenancyConfigError)
  })

  it('rejects a tenant whose site is not an object', () => {
    expect(() => resolveOptions({ tenants: [{ id: 'acme', site: 'Acme' as never }] })).toThrow(/"site" field/)
  })

  it('redirects to the primary host with a 302 unless a status is given', () => {
    expect(resolveOptions({ redirectToPrimaryHost: true }).redirectToPrimaryHost).toBe(302)
    expect(resolveOptions({ redirectToPrimaryHost: 301 }).redirectToPrimaryHost).toBe(301)
  })

  it('sorts root domains longest first', () => {
    expect(resolveOptions({ rootDomains: ['example.com', 'app.example.com'] }).rootDomains)
      .toEqual(['app.example.com', 'example.com'])
  })

  it('normalises both tenant data containers', () => {
    expect(resolveOptions({
      rootDomains: ['localhost'],
      tenants: ['acme', { id: 'globex', public: { name: 'Globex' }, private: { plan: 'pro' } }],
    }).tenants).toEqual([
      { id: 'acme', addresses: [{ subdomain: 'acme' }], public: {}, private: {} },
      { id: 'globex', addresses: [{ subdomain: 'globex' }], public: { name: 'Globex' }, private: { plan: 'pro' } },
    ])
  })

  it('treats undefined address fields as absent in config', () => {
    const tenants = [{ id: 'acme', primary: undefined, addresses: undefined }]
    expect(resolveOptions({ rootDomains: ['localhost'], tenants }).tenants).toStrictEqual([{ id: 'acme', addresses: [{ subdomain: 'acme' }], public: {}, private: {} }])
  })

  it('keeps an explicitly empty resolver list', () => {
    expect(resolveOptions({ resolvers: [] }).resolvers).toEqual([])
  })

  it.each([
    ['a malformed root domain', { rootDomains: ['exa mple.com'] }, /"rootDomains" entry "exa mple.com" is not a valid host/],
    ['a root domain with a port', { rootDomains: ['localhost:3000'] }, /must not include a port/],
    ['unsupported default address', { defaultAddress: 'acme' }, /defaultAddress.*first entry/],
    ['removed domain map', { customDomains: { 'acme.io': 'acme' } }, /Remove "customDomains".*"addresses"/],
    ['removed domain map set to undefined', { customDomains: undefined }, /Remove "customDomains"/],
    ['removed default address set to undefined', { defaultAddress: undefined }, /Remove "defaultAddress"/],
    ['duplicate roots', { rootDomains: ['localhost', 'LocalHost.'] }, /rootDomains.*rootDomains/],
    ['an unknown resolver', { resolvers: ['cookie'] }, /Unknown resolver "cookie"/],
    ['a tenant header that is not a header name', { tenantHeader: 'x tenant' }, /"tenantHeader" must be a header name/],
    ['an empty tenant header', { tenantHeader: '' }, /"tenantHeader" must be a header name/],
    ['the host as tenant header', { tenantHeader: 'Host' }, /"tenantHeader" cannot be "host"/],
    ['x-forwarded-proto as tenant header', { tenantHeader: 'x-forwarded-proto', trustForwardedProto: true, resolvers: ['header'] }, /cannot be "x-forwarded-proto"/],
    ['x-forwarded-host as tenant header', { tenantHeader: 'x-forwarded-host' }, /cannot be "x-forwarded-host"/],
    ['a trustForwardedHost that is not a boolean', { trustForwardedHost: 'yes' }, /"trustForwardedHost" must be true or false/],
    ['an empty tenant in the tenant list', { tenants: [''] }, /"tenants" contains an empty tenant id/],
    ['a tenant object without an id', { tenants: [{ public: {} }] }, /nonempty "id"/],
    ['a tenant whose public data is not an object', { tenants: [{ id: 'acme', public: 'Acme' }] }, /"acme" has a "public" field that is not a plain object/],
    ['a lookup primary in config', { tenants: [{ id: 'acme', primary: { domain: 'acme.io' } }] }, /"acme" has a "primary" field.*"addresses"/],
    ['a date as public data', { tenants: [{ id: 'acme', public: new Date() }] }, /"public".*plain object/],
    ['invalid private data', { tenants: [{ id: 'acme', private: [] }] }, /"private" field/],
    ['a misplaced field', { tenants: [{ id: 'acme', plan: 'pro' }] }, /"plan".*under "private" or "public"/],
    ['invalid wildcard flag', { wildcardSubdomains: 'true' }, /must be true or false/],
    ['wildcard without roots', { wildcardSubdomains: true }, /requires a root/],
    ['wildcard with a list', { wildcardSubdomains: true, rootDomains: ['localhost'], tenants: [] }, /cannot be combined/],
    ['wildcard with lookup', { wildcardSubdomains: true, rootDomains: ['localhost'], resolvers: ['lookup'] }, /cannot be combined/],
    ['a tenant with data listed twice', { rootDomains: ['localhost'], tenants: ['acme', { id: 'acme' }] }, /"acme".*tenants\[0\].*tenants\[1\]/],
    ['a tenant listed again after its data', { rootDomains: ['localhost'], tenants: [{ id: 'acme' }, 'acme'] }, /"acme".*tenants\[0\].*tenants\[1\]/],
    ['a tenant list that is not a list', { tenants: 'acme' }, /must be a list/],
    ['a relative ignore path', { ignorePaths: ['healthz'] }, /must start with "\/"/],
    ['an unknown unknownHost mode', { unknownHost: 'redirect' }, /"unknownHost" must be one of: 404, continue/],
    ['an ignore path with a query', { ignorePaths: ['/healthz?x=1'] }, /must not contain a query/],
  ])('rejects %s', (_, input, message) => {
    expect(() => resolveOptions(input as never)).toThrow(TenancyConfigError)
    expect(() => resolveOptions(input as never)).toThrow(message)
  })
})

describe('getOptionWarnings', () => {
  it('warns when there is no tenant source', () => {
    for (const tenants of [undefined, []])
      expect(getOptionWarnings(resolveOptions({ rootDomains: ['example.com'], tenants }))).toEqual([expect.stringContaining('No tenant source')])
  })

  it('accepts explicit wildcard, lookup and exact-only installations', () => {
    expect(getOptionWarnings(resolveOptions({ rootDomains: ['localhost'], wildcardSubdomains: true }))).toEqual([])
    expect(getOptionWarnings(resolveOptions({}, true))).toEqual([])
    expect(getOptionWarnings(resolveOptions({ tenants: [{ id: 'org_1', addresses: [{ domain: 'acme.io' }] }] }))).toEqual([])
  })
})
