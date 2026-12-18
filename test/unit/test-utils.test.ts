import { describe, expect, it } from 'vitest'
import { urlWithHost } from '../../src/runtime/test-utils/e2e'
import { createMockState } from '../../src/runtime/test-utils/state'

describe('createMockState', () => {
  it('resolves a tenant id as a subdomain of localhost', () => {
    expect(createMockState('acme')).toEqual({
      tenant: { id: 'acme', public: {} },
      tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' },
    })
  })

  it('keeps a tenant\'s public data', () => {
    expect(createMockState({ id: 'acme', public: { name: 'Acme Corp' } }).tenant).toEqual({ id: 'acme', public: { name: 'Acme Corp' } })
    expect(createMockState({ id: 'acme' }).tenant).toEqual({ id: 'acme', public: {} })
  })

  it('models aliases, lookup and wildcard matches', () => {
    expect(createMockState('acme', { host: 'shop.test', isPrimary: null }).tenancy)
      .toEqual({ state: 'tenant', tenantId: 'acme', host: 'shop.test', source: 'static', address: { domain: 'shop.test' }, isPrimary: null })
    expect(createMockState('acme', { source: 'lookup', host: 'shop.test', isPrimary: false }).tenancy)
      .toMatchObject({ source: 'lookup', address: { domain: 'shop.test' }, isPrimary: false })
    expect(createMockState('acme', { source: 'wildcard' }).tenancy)
      .toMatchObject({ source: 'wildcard', address: { subdomain: 'acme' }, isPrimary: true })
  })

  it('resolves no tenant as the apex on localhost', () => {
    expect(createMockState(null)).toEqual({ tenant: null, tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' } })
  })

  it('mocks a reserved subdomain', () => {
    expect(createMockState(null, { host: 'admin.example.com', rootDomain: 'example.com', subdomain: 'admin', state: 'reserved' }).tenancy).toEqual({ state: 'reserved', tenantId: null, host: 'admin.example.com', rootDomain: 'example.com', subdomain: 'admin' })
  })

  it('rejects inconsistent matched addresses', () => {
    expect(() => createMockState('acme', { source: 'lookup', host: 'shop.test', address: { subdomain: 'acme' } })).toThrow(/exact host/)
    expect(() => createMockState('acme', { source: 'wildcard', address: { domain: 'shop.test' } })).toThrow(/primary subdomain/)
  })

  it('mocks an unknown host', () => {
    const place = { host: 'missing.localhost', rootDomain: 'localhost', subdomain: 'missing' }
    expect(createMockState(null, { state: 'unknown', ...place }).tenancy).toEqual({ state: 'unknown', tenantId: null, reason: 'no-match', ...place })
    expect(createMockState(null, { state: 'unknown' })).toEqual({ tenant: null, tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'no-match' } })
    expect(createMockState(null, { state: 'unknown', host: 'evil.com' }).tenancy).toEqual({ state: 'unknown', tenantId: null, host: 'evil.com', reason: 'no-match' })
  })

  it.each([{ resolver: 'path' }, { pathPrefix: '/acme' }])('rejects removed path options %j', (options) => {
    expect(() => createMockState('acme', options as never)).toThrow(/Path tenancy was removed.*host/)
  })

  it('refuses a state that does not match the tenant', () => {
    expect(() => createMockState('acme', { state: 'apex' })).toThrow('Pass `null` as the tenant for the state "apex"')
    expect(() => createMockState(null, { state: 'tenant' })).toThrow('without a tenant')
  })

  it('refuses fields the state does not have', () => {
    expect(() => createMockState('acme', { reserved: true } as never)).toThrow('Replace "reserved"')
    expect(() => createMockState(null, { resolver: 'subdomain' } as never)).toThrow('"resolver"')
    expect(() => createMockState(null, { state: 'unknown', rootDomain: 'localhost' })).toThrow('"rootDomain"')
    expect(() => createMockState(null, { state: 'unknown', reason: 'malformed-host', host: 'bad host', subdomain: 'bad' })).toThrow('"subdomain"')
    expect(() => createMockState(null, { state: 'unknown', reserved: true } as never)).toThrow('"reserved"')
    expect(() => createMockState('acme', { host: null })).toThrow('only an unknown host has')
  })

  it('refuses a tenant without an id', () => {
    expect(() => createMockState('')).toThrow(TypeError)
    expect(() => createMockState({ id: '' })).toThrow(TypeError)
  })

  it('ignores fields given as undefined', () => {
    expect(createMockState('acme', { host: undefined, subdomain: undefined })).toEqual(createMockState('acme'))
  })
})

describe('urlWithHost', () => {
  it('refuses a host with a port, a path or credentials', () => {
    for (const host of ['acme.localhost:3000', 'acme.localhost/x', 'user@acme.localhost', ''])
      expect(() => urlWithHost('/', host)).toThrow(TypeError)
  })
})
