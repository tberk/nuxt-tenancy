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
      unknownTenant: '404',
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
      tenants: ['acme'],
      ignorePaths: ['/healthz'],
      unknownTenant: '404',
    })
  })

  it('sorts root domains longest first', () => {
    expect(resolveOptions({ rootDomains: ['example.com', 'app.example.com'] }).rootDomains)
      .toEqual(['app.example.com', 'example.com'])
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
    ['an unknown resolver', { resolvers: ['header'] }, /Unknown resolver "header"/],
    ['an empty tenant in the tenant list', { tenants: [''] }, /"tenants" contains an empty tenant id/],
    ['a relative ignore path', { ignorePaths: ['healthz'] }, /must start with "\/"/],
    ['an unknown unknownTenant mode', { unknownTenant: 'redirect' }, /"unknownTenant" must be one of: 404, continue/],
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

  it('warns when nothing can resolve', () => {
    expect(getOptionWarnings(resolveOptions({ resolvers: [] })))
      .toEqual([expect.stringContaining('every request is an unknown host')])
  })
})
