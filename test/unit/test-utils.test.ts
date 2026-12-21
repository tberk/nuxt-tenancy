import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from '../../src/runtime/test-utils/e2e'
import { resolveOptions, resolveTenant } from '../../src/runtime/shared'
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

  it('treats an apex host as the root unless the caller describes an alias', () => {
    const host = 'www.example.com'
    expect(createMockState(null, { host }).tenancy).toEqual({ state: 'apex', tenantId: null, host, rootDomain: host })
    const alias = { state: 'apex', tenantId: null, host, rootDomain: 'example.com', subdomain: 'www' }
    expect(createMockState(null, { host, subdomain: 'www' }).tenancy).toEqual(alias)
    expect(createMockState(null, { host, rootDomain: 'example.com' }).tenancy).toEqual(alias)
    expect(createMockState(null, { subdomain: 'www', rootDomain: 'example.com' }).tenancy).toEqual(alias)
  })

  it('derives the reserved label and root from the host or builds the host from them', () => {
    expect(createMockState(null, { state: 'reserved' }).tenancy)
      .toEqual({ state: 'reserved', tenantId: null, host: 'admin.localhost', rootDomain: 'localhost', subdomain: 'admin' })
    const host = 'ops.eu.example.com'
    const place = { rootDomain: 'eu.example.com', subdomain: 'ops' }
    const reserved = { state: 'reserved', tenantId: null, host, ...place }
    expect(createMockState(null, { state: 'reserved', host }).tenancy).toEqual(reserved)
    expect(createMockState(null, { state: 'reserved', ...place }).tenancy).toEqual(reserved)
    expect(createMockState(null, { state: 'reserved', host, ...place }).tenancy).toEqual(reserved)
  })

  it.each([
    { state: 'reserved', host: 'admin' },
    { state: 'reserved', host: 'admin.' },
    { state: 'reserved', host: '.example.com' },
    { state: 'reserved', host: 'admin..example.com' },
    { state: 'reserved', host: 'a.admin.example.com', subdomain: 'admin' },
    { state: 'reserved', host: 'admin.example.com', subdomain: 'admin', rootDomain: 'other.test' },
    { state: 'reserved', subdomain: 'a.admin' },
    { state: 'apex', host: 'a.www.example.com', subdomain: 'www' },
    { state: 'apex', host: 'a.www.example.com', rootDomain: 'example.com' },
    { state: 'apex', host: 'www.example.com', rootDomain: 'other.test' },
    { state: 'apex', host: 'localhost', subdomain: 'www' },
    { state: 'apex', rootDomain: '' },
  ] as const)('rejects inconsistent apex and reserved hosts %j', (options) => {
    expect(() => createMockState(null, options)).toThrow(TypeError)
  })

  it('rejects inconsistent matched addresses', () => {
    expect(() => createMockState('acme', { source: 'lookup', host: 'shop.test', address: { subdomain: 'acme' } })).toThrow(/exact host/)
    expect(() => createMockState('acme', { source: 'wildcard', address: { domain: 'shop.test' } })).toThrow(/primary subdomain/)
  })

  it('mocks an unknown host', () => {
    const place = { host: 'missing.localhost', rootDomain: 'localhost', subdomain: 'missing' }
    expect(createMockState(null, { state: 'unknown', ...place }).tenancy).toEqual({ state: 'unknown', tenantId: null, reason: 'no-match', ...place })
    expect(createMockState(null, { state: 'unknown' })).toEqual(createMockState(null, { state: 'unknown', ...place }))
    expect(createMockState(null, { state: 'unknown', host: place.host, rootDomain: 'localhost' }).tenancy).toMatchObject(place)
    const malformed = { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }
    expect(createMockState(null, { state: 'unknown', reason: 'malformed-host' }).tenancy).toEqual(malformed)
    expect(createMockState(null, { state: 'unknown', host: null }).tenancy).toEqual(malformed)
    expect(createMockState(null, { state: 'unknown', host: 'evil.com' }).tenancy).toEqual({ state: 'unknown', tenantId: null, host: 'evil.com', reason: 'no-match' })
  })

  it('agrees with the host directory, including exact matches below a root', () => {
    const directory = resolveOptions({
      rootDomains: ['example.com', 'localhost'],
      reservedSubdomains: ['admin'],
      tenants: [
        { id: 'Org_1', addresses: [{ subdomain: 'shop' }, { domain: 'alias.example.com' }, { domain: 'shop.test' }] },
        { id: 'Globex', addresses: [{ domain: 'example.com' }] },
      ],
    })
    for (const [tenant, options, host] of [
      ['Org_1', { address: { subdomain: 'shop' }, host: 'shop.example.com' }, 'shop.example.com'],
      ['Org_1', { address: { domain: 'alias.example.com' }, rootDomain: 'example.com', isPrimary: false }, 'alias.example.com'],
      ['Org_1', { host: 'shop.test', isPrimary: null }, 'shop.test'],
      ['Globex', { host: 'example.com', rootDomain: 'example.com' }, 'example.com'],
      [null, { state: 'apex', subdomain: 'www' }, 'www.localhost'],
      [null, { state: 'reserved' }, 'admin.localhost'],
      [null, { state: 'unknown' }, 'missing.localhost'],
      [null, { state: 'unknown', host: 'missing.example.com', subdomain: 'missing' }, 'missing.example.com'],
      [null, { state: 'unknown', host: 'eu.shop.example.com', rootDomain: 'example.com' }, 'eu.shop.example.com'],
      [null, { state: 'unknown', host: null }, null],
    ] as const) {
      expect(createMockState(tenant, options).tenancy).toEqual(resolveTenant(host, directory))
    }
    const wildcard = resolveOptions({ rootDomains: ['example.com'], wildcardSubdomains: true })
    expect(createMockState('acme', { source: 'wildcard', host: 'acme.example.com' }).tenancy)
      .toEqual(resolveTenant('acme.example.com', wildcard))
  })

  it('keeps the case-sensitive ID and exact lookup address under a root', () => {
    const host = 'eu.shop.example.com'
    expect(createMockState('Org_1', { source: 'lookup', host, rootDomain: 'example.com' }).tenancy)
      .toEqual({ state: 'tenant', tenantId: 'Org_1', source: 'lookup', host, address: { domain: host }, rootDomain: 'example.com', isPrimary: true })
  })

  it.each([
    [' acme', { host: 'shop.test' }],
    ['Org_1', {}],
    ['acme', { host: 'acme.localhost:3000' }],
    ['acme', { host: 'shop.test', rootDomain: 'localhost' }],
    ['acme', { host: 'shop.test', address: { domain: 'other.test' } }],
    ['acme', { host: 'shop.test', address: { subdomain: 'other' } }],
    ['acme', { address: { subdomain: 'shop' }, subdomain: 'other' }],
    ['acme', { source: 'lookup', host: 'example.com', rootDomain: 'example.com' }],
    ['acme', { source: 'wildcard', subdomain: 'other' }],
    [{ id: 'acme', public: { name: 'Acme' } }, { source: 'wildcard' }],
    ['acme', { source: 'wildcard', isPrimary: null }],
    ['acme', { isPrimary: null }],
    ['acme', { overridden: { host: 'bad host' } }],
    [null, { state: 'unknown', host: 'localhost', rootDomain: 'localhost' }],
    [null, { state: 'unknown', host: 'bad host' }],
    [null, { state: 'unknown', host: 'shop.test', subdomain: 'other' }],
    [null, { state: 'unknown', reason: 'no-match', host: null }],
    [null, { state: 'unknown', host: null, overridden: { host: 'localhost' } }],
    [null, { state: 'unknown', reason: 'malformed-host', host: 'shop.test' }],
  ] as const)('rejects inconsistent outcomes for %s with %j', (tenant, options) => {
    expect(() => createMockState(tenant, options)).toThrow(TypeError)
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
    expect(() => createMockState(null, { state: 'reserved', host: null })).toThrow('only an unknown host has')
  })

  it('refuses a tenant without an id', () => {
    expect(() => createMockState('')).toThrow(TypeError)
    expect(() => createMockState({ id: '' })).toThrow(TypeError)
  })

  it('ignores fields given as undefined', () => {
    expect(createMockState('acme', { host: undefined, subdomain: undefined })).toEqual(createMockState('acme'))
  })
})

describe('e2e helpers', () => {
  let server: ReturnType<typeof createServer>
  let port: number

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/bytes') {
        res.write(Buffer.from([0, 0xFF, 0xE2]))
        res.end(Buffer.from([0x82, 0xAC]))
        return
      }
      if (req.url === '/moved') {
        res.writeHead(302, { Location: '/' })
        res.end()
        return
      }
      if (req.url === '/missing') {
        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end('Not Found')
        return
      }
      let body = ''
      req.setEncoding('utf8')
      req.on('data', chunk => (body += chunk))
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          method: req.method,
          host: req.headers.host ?? null,
          custom: req.headers['x-custom'] ?? null,
          body: body || null,
        }))
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
    setTestContext({ options: {} as never, url: `http://127.0.0.1:${port}/`, serverLogs: [] })
  })

  afterAll(async () => {
    setTestContext(undefined as never)
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()))
  })

  it('sends the method, headers, body and host over any Host header in options', async () => {
    const res = await fetchWithHost('/echo', 'acme.localhost', {
      method: 'POST',
      headers: { 'Host': 'globex.localhost', 'x-custom': 'yes', 'content-type': 'text/plain' },
      body: 'hello',
    })
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/json')
    expect(JSON.parse(res.body)).toEqual({ method: 'POST', host: 'acme.localhost', custom: 'yes', body: 'hello' })
  })

  it('sends an empty Host without substituting the test server address', async () => {
    const res = await fetchWithHost('/echo', '')
    expect(JSON.parse(res.body).host).toBe('')
  })

  it('keeps an empty host even when the options supply a Host header', async () => {
    const res = await fetchWithHost('/echo', '', { headers: { Host: 'globex.localhost' } })
    expect(JSON.parse(res.body).host).toBe('')
  })

  it('keeps invalid UTF-8 bytes and decodes a character split across chunks', async () => {
    const res = await fetchWithHost('/bytes', 'acme.localhost')
    expect(res.bytes).toEqual(Buffer.from([0, 0xFF, 0xE2, 0x82, 0xAC]))
    expect(res.body).toBe('\0�€')
  })

  it('answers 404 without throwing and does not follow redirects', async () => {
    const missing = await fetchWithHost('/missing', 'initech.localhost')
    expect(missing.status).toBe(404)
    expect(missing.body).toBe('Not Found')

    const moved = await fetchWithHost('/moved', 'acme.localhost')
    expect(moved.status).toBe(302)
    expect(moved.bytes).toEqual(Buffer.alloc(0))
    expect(moved.body).toBe('')
    expect(moved.headers.location).toBe('/')
  })

  it.each(['acme.localhost', 'Globex.Example.com', '127.0.0.1', '127.0.0.2'])('keeps the server port, path and query on %s', (host) => {
    const target = new URL(urlWithHost('/dashboard?tab=1#billing', host))
    expect(target.hostname).toBe(host.toLowerCase())
    expect(target.hash).toBe('#billing')
    expect(target.port).toBe(String(port))
    expect(target.pathname + target.search).toBe('/dashboard?tab=1')
  })

  it.each(['acme.123', '127.1', '127.2', '0x7f000001'])('refuses %s when a URL would ignore or rewrite it', (host) => {
    expect(() => urlWithHost('/', host)).toThrow(TypeError)
  })

  it('refuses a host with a port, a path or credentials', () => {
    for (const host of ['acme.localhost:3000', 'acme.localhost/x', 'user@acme.localhost', ''])
      expect(() => urlWithHost('/', host)).toThrow(TypeError)
  })
})
