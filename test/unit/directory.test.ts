import { describe, expect, it } from 'vitest'
import { resolveDeployment } from '../../src/runtime/shared/deployment'
import { getTenantList, matchDirectory, matchHost } from '../../src/runtime/shared/resolve'
import { primaryHost } from '../../src/runtime/shared/directory'
import { resolveOptions, resolveTenant, TenancyConfigError } from '../../src/runtime/shared'

const rootDomains = ['example.com', 'eu.example.com']
const tenants = [
  { id: 'Org_1', addresses: [{ subdomain: 'Shop' }, { domain: 'Outside.TEST.' }, { subdomain: 'Old' }], private: { plan: 'pro' } },
  { id: 'org_1', addresses: [{ domain: 'EU.Example.COM.' }, { domain: 'old.deep.eu.example.com' }] },
] as const

describe('static host ownership', () => {
  const options = resolveOptions({ rootDomains, tenants })
  const { index } = options

  it('keeps opaque IDs and normalizes addresses, including every relative alias', () => {
    expect([...index.byId.keys()]).toEqual(['Org_1', 'org_1'])
    for (const root of rootDomains) {
      for (const label of ['shop', 'old']) {
        const host = label + '.' + root
        expect(index.byHost.get(host)?.tenant).toBe(index.byId.get('Org_1'))
        expect(index.byHost.get(host)?.address).toEqual({ subdomain: label })
        expect(resolveTenant(host + '.:8080', options)).toMatchObject({ tenantId: 'Org_1', rootDomain: root, subdomain: label })
      }
    }
    expect(resolveTenant('outside.test', options).tenantId).toBe('Org_1')
    expect(resolveTenant('old.deep.eu.example.com', options)).toMatchObject({ tenantId: 'org_1', rootDomain: 'eu.example.com' })
    expect(resolveTenant('eu.example.com', options)).toMatchObject({ tenantId: 'org_1', rootDomain: 'eu.example.com' })
    expect(resolveTenant('www.eu.example.com', options).state).toBe('apex')
    expect(resolveTenant('example.com', options).state).toBe('apex')
  })

  it('chooses the first address under the current or sole root, never by root order', () => {
    const first = index.byId.get('Org_1')!.primary
    const second = index.byId.get('org_1')!.primary
    expect(primaryHost(first, rootDomains, null)).toBeNull()
    expect(primaryHost(first, rootDomains, 'eu.example.com')).toBe('shop.eu.example.com')
    expect(primaryHost(first, rootDomains, 'unrelated.test')).toBeNull()
    expect(primaryHost(first, ['localhost'], null)).toBe('shop.localhost')
    expect(primaryHost(second, rootDomains, null)).toBe('eu.example.com')
  })

  it('compares aliases to the primary in their own root', () => {
    expect(matchHost('shop.eu.example.com', rootDomains).rootDomain).toBe('eu.example.com')
    expect(matchDirectory('shop.eu.example.com', options)).toMatchObject({ state: 'tenant', source: 'static', isPrimary: true })
    expect(matchDirectory('old.eu.example.com', options)).toMatchObject({ isPrimary: false, address: { subdomain: 'old' } })
    expect(matchDirectory('outside.test', options)).toMatchObject({ isPrimary: null })
    expect(matchDirectory('eu.example.com', options)).toMatchObject({ isPrimary: true, address: { domain: 'eu.example.com' } })
    expect(matchDirectory('www.eu.example.com', options)).toMatchObject({ state: 'apex' })
  })

  it('keeps ordered config separate from frozen snapshots and indexes', () => {
    const { index, ...config } = options
    const list = getTenantList(options)!
    expect(list.map(t => t.id)).toEqual(['Org_1', 'org_1'])
    expect(list[0]).toBe(index.byId.get('Org_1'))
    expect(list[0]).toStrictEqual({ id: 'Org_1', primary: { subdomain: 'shop' }, public: {}, private: { plan: 'pro' } })
    expect(list[0]!.private).not.toBe(tenants[0].private)
    expect(Object.isFrozen(list[0]!.primary)).toBe(true)
    expect(Object.isFrozen(list)).toBe(true)
    expect(config.tenants![0]).not.toHaveProperty('primary')
    expect(config.tenants![0]!.addresses).toHaveLength(3)
    expect(resolveOptions(JSON.parse(JSON.stringify(config))).index).toEqual(index)
  })

  it('omits undefined object fields in both config and snapshots without changing the input', () => {
    const theme = { logo: undefined, color: null }
    const entry = { id: 'acme', public: { themes: [theme] }, private: { settings: theme }, site: { url: undefined } }
    const { index, ...config } = resolveOptions({ rootDomains, tenants: [entry, 'globex'] })
    const data = { public: { themes: [{ color: null }] }, private: { settings: { color: null } }, site: {} }
    expect(config.tenants![0]).toStrictEqual({ ...data, id: 'acme', addresses: [{ subdomain: 'acme' }] })
    expect(index.byId.get('acme')).toStrictEqual({ ...data, id: 'acme', primary: { subdomain: 'acme' } })
    expect(resolveOptions(JSON.parse(JSON.stringify(config))).index).toStrictEqual(index)
    expect(theme).toHaveProperty('logo')
  })

  it('rejects undefined array elements, holes and cycles in configuration data', () => {
    const cycle: unknown[] = []
    cycle.push(cycle)
    for (const items of [[undefined], Array(1), cycle]) {
      const entry = { id: 'acme', public: { items } }
      expect(() => resolveOptions({ rootDomains, tenants: [entry] })).toThrow(/non-serializable/)
    }
  })

  it('keeps an exact tenant domain out of the apex when customDomain is disabled', () => {
    const options = resolveOptions({ rootDomains, tenants, resolvers: ['subdomain'] })
    expect(resolveTenant('eu.example.com', options).state).toBe('unknown')
    expect(resolveTenant('example.com', options).state).toBe('apex')
    expect(resolveTenant('shop.eu.example.com', options).tenantId).toBe('Org_1')
  })

  it('keeps shorthand case and replaces it completely with an explicit list', () => {
    const known = resolveOptions({ rootDomains, tenants: ['AcMe', { id: 'Globex', addresses: [{ domain: 'globex.test' }] }] })
    expect(resolveTenant('acme.example.com', known).tenantId).toBe('AcMe')
    expect(resolveTenant('globex.example.com', known).state).toBe('unknown')
    expect(resolveTenant('globex.test', known).tenantId).toBe('Globex')
  })

  it('keeps roots and empty lists closed unless wildcard is explicitly enabled', () => {
    const closed = resolveOptions({ rootDomains })
    const empty = resolveOptions({ rootDomains, tenants: [] })
    expect(getTenantList(closed)).toBeNull()
    expect(getTenantList(empty)).toEqual([])
    for (const config of [closed, empty])
      expect(resolveTenant('acme.example.com', config).state).toBe('unknown')
    const open = resolveOptions({ rootDomains: ['example.com', 'eu.example.com'], wildcardSubdomains: true, reservedSubdomains: ['Admin'] })
    expect(matchDirectory('admin.eu.example.com', open).state).toBe('reserved')
    expect(matchDirectory('acme.eu.example.com', open)).toMatchObject({
      source: 'wildcard', isPrimary: true, tenant: { id: 'acme', primary: { subdomain: 'acme' }, public: {}, private: {} },
    })
    expect(resolveTenant('Acme.eu.example.com', open)).toMatchObject({ tenantId: 'acme', rootDomain: 'eu.example.com' })
    for (const host of ['example.com', 'eu.example.com', 'www.example.com', 'admin.eu.example.com', 'too.deep.example.com', 'elsewhere.test'])
      expect(resolveTenant(host, open).tenantId).toBeNull()
  })

  it.each([
    ['acme', 'acme'],
    [' acme'],
    ['globex '],
    ['org_1'],
    [{ id: 'bad', addresses: [] }],
    [{ id: 'bad', addresses: [null] }],
    [{ id: 'bad', addresses: [{ domain: 'x.test', subdomain: 'x' }] }],
    [{ id: 'bad', addresses: [{ domain: 'x.test', typo: true }] }],
    [{ id: 'bad', addresses: [{ domain: 'x.test:443' }] }],
    [{ id: 'bad', addresses: [{ domain: '127.1' }] }],
    [{ id: 'bad', addresses: [{ subdomain: ' deep' }] }],
    [{ id: 'bad', addresses: [{ subdomain: 'too.deep' }] }],
    [{ id: 'bad', addresses: [{ subdomain: 'eu' }] }],
    [{ id: 'bad', addresses: [{ domain: 'www.eu.example.com' }] }],
    [{ id: 'bad', addresses: [{ domain: 'admin.example.com' }] }],
    [{ id: 'bad', addresses: [{ domain: 'a.test' }, { domain: 'A.TEST.' }] }],
  ])('rejects invalid or conflicting definitions starting with %j', (...entries) => {
    expect(() => resolveOptions({ rootDomains, reservedSubdomains: ['admin'], tenants: entries as never })).toThrow(TenancyConfigError)
  })

  it('names both declarations of a normalized host', () => {
    expect(() => resolveOptions({ rootDomains, tenants: ['Acme', { id: 'Globex', addresses: [{ domain: 'ACME.eu.example.com.' }] }] }))
      .toThrow(/acme.eu.example.com.*tenants\[0\].*Acme.*tenants\[1\].*Globex/)
  })

  it.each([
    { tenants: ['acme'] },
    { rootDomains: ['localhost', 'www.localhost'] },
    { rootDomains: ['localhost', 'admin.localhost'], reservedSubdomains: ['admin'] },
    { rootDomains: ['127.0.0.1'], tenants: ['shop'], apexSubdomains: [] },
    { rootDomains: ['a.'.repeat(124) + 'test'], tenants: ['shop'], apexSubdomains: [] },
    { rootDomains: 'localhost' },
    { rootDomains, tenants: [{ id: 'acme', public: { bad: new Map() } }] },
  ])('rejects unreachable expansions or invalid configuration %j', (input) => {
    expect(() => resolveOptions(input as never)).toThrow(TenancyConfigError)
  })
})

describe('deployment overrides', () => {
  const capabilities = { lookup: false, hasTenantList: true, ignorePaths: ['/health'] }
  const { index, ...config } = resolveOptions({ rootDomains: ['localhost'], tenants: ['acme', 'globex'] })

  it('rebuilds aliases and IDs without retaining old hosts', () => {
    const next = resolveDeployment({ ...config, rootDomains, tenants }, capabilities, ['host'])
    expect(next.index.byHost.get('shop.example.com')?.tenant.id).toBe('Org_1')
    expect(next.index.byHost.has('acme.localhost')).toBe(false)
    expect(index.byHost.has('acme.localhost')).toBe(true)
  })

  it.each([
    { tenants: ['acme', 'Acme'] },
    { tenants: false },
    { tenants: [], wildcardSubdomains: true },
    { resolvers: ['lookup'] },
    { trustForwardedHost: true },
    { trustForwardedProto: true },
    { trustForwardedHost: 'true' },
    { rootDomains: ['acme.localhost', 'localhost'] },
  ])('rejects invalid overrides %j', (overrides) => {
    expect(() => resolveDeployment({ ...config, ...overrides }, capabilities, ['host'])).toThrow(TenancyConfigError)
  })

  it('allows narrowing a checked exclusion but rejects newly skipped paths', () => {
    const deploy = (path: string) => resolveDeployment({ ...config, ignorePaths: [path] }, capabilities, null)
    expect(deploy('/health/live').ignorePaths).toEqual(['/health/live'])
    expect(() => deploy('/healthz')).toThrow('ignorePaths')
    expect(() => deploy('/')).toThrow('ignorePaths')
  })

  it('rejects the removed path resolver even without cached routes', () => {
    expect(() => resolveDeployment({ ...config, resolvers: ['subdomain', 'path'] }, capabilities, null)).toThrow(/Remove "path".*subdomains or custom domains/)
  })

  it('allows absent list representations only when the build omitted the list', () => {
    for (const tenants of [undefined, null, '']) {
      const input = { ...config, tenants }
      expect(() => resolveDeployment(input, capabilities, null)).toThrow(/requires a "tenants" list/)
      expect(resolveDeployment(input, { ...capabilities, hasTenantList: false }, null).tenants).toBeNull()
    }
    for (const hasTenantList of [true, false])
      expect(resolveDeployment({ ...config, tenants: [] }, { ...capabilities, hasTenantList }, null).tenants).toEqual([])
  })

  it('checks for a discovered resolver even if an override omits lookup', () => {
    expect(() => resolveDeployment({ ...config, tenants: null, wildcardSubdomains: true }, { ...capabilities, hasTenantList: false, lookup: true }, null)).toThrow(/server\/tenancy/)
  })
})
