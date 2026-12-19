import { describe, expect, it } from 'vitest'
import { validResponse } from '../../src/runtime/app/validate'

const host = 'acme.localhost'
const place = { host, rootDomain: 'localhost', subdomain: 'acme' }
const tenant = { id: 'Org_1', public: { nested: [true, null, { name: 'Acme' }] } }
const tenancy = { ...place, state: 'tenant', tenantId: tenant.id, address: { domain: host }, isPrimary: false, source: 'lookup' }
const other = { ...place, tenantId: null }

describe('public bootstrap', () => {
  it('accepts JSON application data, exact addresses and ambiguous primaries', () => {
    expect(validResponse({ tenant, tenancy, site: { name: 'Acme' } }, host, false)).toBe(true)
    expect(validResponse({ tenant, tenancy: { ...tenancy, source: 'static', address: { subdomain: 'acme' } } }, host, false)).toBe(true)
    const domain = 'alias.test'
    const exact = { ...tenancy, host: domain, address: { domain }, isPrimary: null }
    const { rootDomain, subdomain, ...alias } = exact
    expect(validResponse({ tenant, tenancy: alias }, domain, false)).toBe(true)
  })

  it('rejects Site Config stack controls on the wire', () => {
    for (const site of [{ _priority: 99 }, { _context: 'spoofed' }, { _internal: true }])
      expect(validResponse({ tenant, tenancy, site }, host, false)).toBe(false)
  })

  it('accepts wildcard, apex, reserved and continued unknown outcomes', () => {
    const wildcard = { ...tenancy, source: 'wildcard', address: { subdomain: 'acme' }, tenantId: 'acme', isPrimary: true }
    expect(validResponse({ tenant: { id: 'acme', public: {} }, tenancy: wildcard }, host, false)).toBe(true)
    for (const outcome of [{ state: 'apex' }, { state: 'reserved' }, { state: 'unknown', reason: 'no-match' }])
      expect(validResponse({ tenant: null, tenancy: { ...other, ...outcome } }, host, false)).toBe(true)
  })

  it('accepts a simulated host only in development and only on its real origin', () => {
    const value = { tenant, tenancy: { ...tenancy, overridden: { host: 'localhost' } } }
    expect(validResponse(value, 'localhost', true)).toBe(true)
    expect(validResponse(value, 'localhost', false)).toBe(false)
    expect(validResponse(value, 'globex.localhost', true)).toBe(false)
    for (const host of ['', null, 'invalid_host', 'LOCALHOST', 'localhost:3000']) {
      const invalid = { ...tenancy, overridden: { host } }
      expect(validResponse({ tenant, tenancy: invalid }, host, true)).toBe(false)
    }
  })

  it('rejects inconsistent outcomes and extra fields without interpreting business data', () => {
    for (const fields of [
      { source: 'wildcard' }, { source: 'header' }, { tenantId: 'org_1' }, { rootDomain: 'other' },
      { subdomain: 'other' }, { address: { domain: host, subdomain: 'acme' } },
      { isPrimary: null }, { isPrimary: 1 }, { reason: 'no-match' }, { private: {} },
    ])
      expect(validResponse({ tenant, tenancy: { ...tenancy, ...fields } }, host, false)).toBe(false)
    for (const fields of [
      { state: 'tenant' }, { state: 'apex', source: 'static' }, { state: 'unknown' },
      { state: 'unknown', reason: 'malformed-host' }, { state: 'reserved', subdomain: null },
    ])
      expect(validResponse({ tenant: null, tenancy: { ...other, ...fields } }, host, false)).toBe(false)
    for (const invalid of [null, [], { tenant, tenancy, private: {} }, { tenant: { ...tenant, public: [] }, tenancy }])
      expect(validResponse(invalid, host, false)).toBe(false)
  })
})
