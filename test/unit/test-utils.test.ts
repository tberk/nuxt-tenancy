import { describe, expect, it } from 'vitest'
import { urlWithHost } from '../../src/runtime/test-utils/e2e'
import { createMockState } from '../../src/runtime/test-utils/state'

describe('createMockState', () => {
  it('resolves a tenant id as a subdomain of localhost', () => {
    expect(createMockState('acme')).toEqual({
      tenant: { id: 'acme', public: {} },
      tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', resolver: 'subdomain', rootDomain: 'localhost', subdomain: 'acme' },
    })
  })

  it('keeps a tenant\'s public data', () => {
    expect(createMockState({ id: 'acme', public: { name: 'Acme Corp' } }).tenant).toEqual({ id: 'acme', public: { name: 'Acme Corp' } })
    expect(createMockState({ id: 'acme' }).tenant).toEqual({ id: 'acme', public: {} })
  })

  it('places a tenant where its resolver serves it', () => {
    expect(createMockState('acme', { resolver: 'path' }).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'localhost', resolver: 'path', rootDomain: 'localhost', pathPrefix: '/acme' })
    expect(createMockState('acme', { resolver: 'header' }).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'localhost', resolver: 'header', rootDomain: 'localhost' })
    expect(createMockState('acme', { resolver: 'customDomain' }).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.test', resolver: 'customDomain' })
    expect(createMockState('acme', { resolver: 'lookup' }).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.localhost', resolver: 'lookup', rootDomain: 'localhost', subdomain: 'acme' })
  })

  it('leaves out the root domain and subdomain of a given host', () => {
    expect(createMockState('acme', { host: 'acme.io', resolver: 'customDomain' }).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.io', resolver: 'customDomain' })
    expect(createMockState('acme', { host: 'acme.example.com', rootDomain: 'example.com', subdomain: 'acme' }).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.example.com', resolver: 'subdomain', rootDomain: 'example.com', subdomain: 'acme' })
    expect(createMockState('acme', { resolver: 'path', host: 'example.com' }).tenancy).toEqual({ state: 'tenant', tenantId: 'acme', host: 'example.com', resolver: 'path', pathPrefix: '/acme' })
  })

  it('resolves no tenant as the apex on localhost', () => {
    expect(createMockState(null)).toEqual({ tenant: null, tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' } })
  })

  it('mocks a reserved subdomain', () => {
    expect(createMockState(null, { host: 'admin.example.com', rootDomain: 'example.com', subdomain: 'admin', reserved: true }).tenancy).toEqual({ state: 'apex', tenantId: null, host: 'admin.example.com', rootDomain: 'example.com', subdomain: 'admin', reserved: true })
  })

  it('mocks an unknown host', () => {
    const place = { host: 'missing.localhost', rootDomain: 'localhost', subdomain: 'missing' }
    expect(createMockState(null, { state: 'unknown', ...place }).tenancy).toEqual({ state: 'unknown', tenantId: null, reason: 'no-match', ...place })
    expect(createMockState(null, { state: 'unknown' })).toEqual({ tenant: null, tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'no-match' } })
    expect(createMockState(null, { state: 'unknown', host: 'evil.com' }).tenancy).toEqual({ state: 'unknown', tenantId: null, host: 'evil.com', reason: 'no-match' })
  })

  it('refuses a state that does not match the tenant', () => {
    expect(() => createMockState('acme', { state: 'apex' })).toThrow('Pass `null` as the tenant for the state "apex"')
    expect(() => createMockState(null, { state: 'tenant' })).toThrow('without a tenant')
  })

  it('refuses fields the state does not have', () => {
    expect(() => createMockState('acme', { reserved: true })).toThrow('"reserved", which a resolution in the state "tenant" does not have')
    expect(() => createMockState(null, { resolver: 'subdomain' })).toThrow('"resolver"')
    expect(() => createMockState(null, { state: 'unknown', rootDomain: 'localhost' })).toThrow('"rootDomain"')
    expect(() => createMockState(null, { state: 'unknown', reason: 'malformed-host', host: 'bad host', subdomain: 'bad' })).toThrow('"subdomain"')
    expect(() => createMockState(null, { state: 'unknown', reserved: true })).toThrow('"reserved"')
    expect(() => createMockState('acme', { host: null })).toThrow('only an unknown host has')
  })

  it('refuses a tenant without an id', () => {
    expect(() => createMockState('')).toThrow(TypeError)
    expect(() => createMockState({ id: '' })).toThrow(TypeError)
  })

  it('ignores fields given as undefined', () => {
    expect(createMockState('acme', { host: undefined, pathPrefix: undefined })).toEqual(createMockState('acme'))
  })
})

describe('urlWithHost', () => {
  it('refuses a host with a port, a path or credentials', () => {
    for (const host of ['acme.localhost:3000', 'acme.localhost/x', 'user@acme.localhost', ''])
      expect(() => urlWithHost('/', host)).toThrow(TypeError)
  })
})
