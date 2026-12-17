import { describe, expect, it } from 'vitest'
import { getOptionWarnings, resolveOptions, TenancyConfigError } from '../../src/runtime/shared'

describe('resolveOptions', () => {
  it('applies defaults', () => {
    expect(resolveOptions()).toEqual({
      rootDomains: [],
      resolvers: ['customDomain', 'subdomain'],
      customDomains: {},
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

  it('normalises hosts and deduplicates lists', () => {
    const resolved = resolveOptions({
      rootDomains: ['Example.com', 'example.com.', 'localhost'],
      resolvers: ['subdomain', 'subdomain'],
      customDomains: { 'ACME.io.': 'acme' },
      tenants: ['acme', 'acme'],
      ignorePaths: ['/healthz', '/healthz'],
    })
    expect(resolved).toEqual({
      rootDomains: ['example.com', 'localhost'],
      resolvers: ['subdomain'],
      customDomains: { 'acme.io': 'acme' },
      tenants: [{ id: 'acme', public: {}, private: {} }],
      ignorePaths: ['/healthz'],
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

  it('normalises apex and reserved subdomains', () => {
    const resolved = resolveOptions({ apexSubdomains: [' WWW ', 'www'], reservedSubdomains: ['app', 'Admin'] })
    expect(resolved.apexSubdomains).toEqual(['www'])
    expect(resolved.reservedSubdomains).toEqual(['app', 'admin'])
    expect(resolveOptions({ apexSubdomains: [] }).apexSubdomains).toEqual([])
  })

  it.each([
    [{ apexSubdomains: ['www.eu'] }, /single subdomain label/],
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
      tenants: ['acme', { id: 'globex', public: { name: 'Globex' }, private: { plan: 'pro' } }],
    }).tenants).toEqual([
      { id: 'acme', public: {}, private: {} },
      { id: 'globex', public: { name: 'Globex' }, private: { plan: 'pro' } },
    ])
  })

  it('treats undefined address fields as absent in config', () => {
    const tenants = [{ id: 'acme', primary: undefined, addresses: undefined }]
    expect(resolveOptions({ tenants }).tenants).toStrictEqual([{ id: 'acme', public: {}, private: {} }])
  })

  it('keeps an explicitly empty resolver list', () => {
    expect(resolveOptions({ resolvers: [] }).resolvers).toEqual([])
  })

  it.each([
    ['a malformed root domain', { rootDomains: ['exa mple.com'] }, /"rootDomains" entry "exa mple.com" is not a valid host/],
    ['a root domain with a port', { rootDomains: ['localhost:3000'] }, /must not include a port/],
    ['a malformed custom domain', { customDomains: { 'http://acme.io': 'acme' } }, /"customDomains" entry/],
    ['a custom domain with a port', { customDomains: { 'acme.io:443': 'acme' } }, /must not include a port/],
    ['an empty tenant id', { customDomains: { 'acme.io': ' ' } }, /empty tenant id/],
    ['conflicting custom domains', { customDomains: { 'acme.io': 'acme', 'ACME.io': 'other' } }, /both "acme" and "other"/],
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
    ['a tenant with data listed twice', { tenants: ['acme', { id: 'acme' }] }, /lists "acme" more than once/],
    ['a tenant listed again after its data', { tenants: [{ id: 'acme' }, 'acme'] }, /lists "acme" more than once/],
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
  it('has nothing to say about a working setup', () => {
    expect(getOptionWarnings(resolveOptions({ rootDomains: ['example.com'] }))).toEqual([])
  })

  it('warns when the subdomain resolver has no root domains', () => {
    expect(getOptionWarnings(resolveOptions({ customDomains: { 'acme.io': 'acme' } })))
      .toEqual([expect.stringContaining('"rootDomains" is empty')])
  })

  it('warns about tenant ids that cannot be subdomains', () => {
    expect(getOptionWarnings(resolveOptions({ rootDomains: ['example.com'], tenants: ['acme', 'Big Co'] })))
      .toEqual([expect.stringContaining('Big Co')])
  })

  it('warns about tenant ids that an apex or reserved subdomain hides', () => {
    expect(getOptionWarnings(resolveOptions({ rootDomains: ['example.com'], reservedSubdomains: ['app'], tenants: ['acme', 'www', 'app'] })))
      .toEqual([expect.stringContaining('so the "subdomain" resolver never matches them: www, app')])
  })

  it('warns about custom domains mapped to tenants that are not listed', () => {
    expect(getOptionWarnings(resolveOptions({
      rootDomains: ['example.com'],
      customDomains: { 'acme.io': 'acme', 'initech.io': 'initech' },
      tenants: ['acme'],
    }))).toEqual([expect.stringContaining('not in "tenants", so they have no tenant data: initech')])
  })

  it('warns when nothing can resolve', () => {
    expect(getOptionWarnings(resolveOptions({ resolvers: [] })))
      .toEqual([expect.stringContaining('every request is an unknown host')])
  })
})
