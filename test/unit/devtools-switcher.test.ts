import { describe, expect, it, vi } from 'vitest'
import { describeSwitcher, getTenantsURL, isLocalHost, joinTargetPath, loadTenants, openFreeHost } from '../../client/src/switcher'
import type { AppLocation, SwitchModel } from '../../client/src/switcher'
import type { DevtoolsSnapshot, DevtoolsTenantsResponse } from '../../src/runtime/shared/devtools'
import type { Tenancy } from '../../src/runtime/shared/types'

const location: AppLocation = { protocol: 'http:', hostname: 'acme.localhost', port: '3000' }

function response(rest: Partial<DevtoolsTenantsResponse> = {}): DevtoolsTenantsResponse {
  return {
    version: 8,
    baseURL: '/',
    host: 'acme.localhost',
    options: { rootDomains: ['localhost'], apexSubdomains: ['www'], reservedSubdomains: ['admin'] },
    tenants: [{ id: 'acme', addresses: [{ subdomain: 'acme' }, { domain: 'acme.io' }] }, { id: 'globex', addresses: [{ subdomain: 'globex' }] }],
    seen: [{ tenantId: 'hooli', source: 'lookup', host: 'hooli.localhost' }],
    override: { enabled: true, current: null },
    ...rest,
  }
}

const acme: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' }

function snapshot(tenancy: Tenancy | null = acme, path: string | null = '/dashboard'): DevtoolsSnapshot {
  return {
    bootstrap: tenancy ? 'resolved' : 'pending',
    state: tenancy ? { tenant: tenancy.tenantId ? { id: tenancy.tenantId, public: {} } : null, tenancy } as never : null,
    route: path ? { path, matched: true, scopes: [], inScope: true } : null,
    error: null,
  }
}

/** The ways of a row, as label, how it opens and its URL. */
function ways(model: SwitchModel, id: string | null) {
  return model.rows.find(row => row.id === id)?.ways.map(way => [way.label, way.via, way.href])
}

describe('isLocalHost', () => {
  it('takes localhost, the names below it and loopback addresses', () => {
    for (const host of ['localhost', 'acme.localhost', 'a.b.localhost', '127.0.0.1', '127.1.2.3', '[::1]'])
      expect(isLocalHost(host), host).toBe(true)
  })

  it('refuses any other host', () => {
    for (const host of ['acme.io', 'localhost.io', 'notlocalhost', '10.0.0.1', 'acme.test'])
      expect(isLocalHost(host), host).toBe(false)
  })
})

describe('joinTargetPath', () => {
  it('puts the path below the base URL', () => {
    expect(joinTargetPath('/', '/dashboard')).toBe('/dashboard')
    expect(joinTargetPath('/', '/')).toBe('/')
    expect(joinTargetPath('/app/', '/acme/settings/help')).toBe('/app/acme/settings/help')
    expect(joinTargetPath('/app/', '/')).toBe('/app/')
  })
})

describe('describeSwitcher', () => {
  it('lists the apex, the tenants, then the tenants the dev server saw', () => {
    const model = describeSwitcher({ data: response(), location, snapshot: snapshot() })
    expect(model.rows.map(row => [row.id, row.source])).toEqual([[null, 'apex'], ['acme', 'tenants'], ['globex', 'tenants'], [null, 'reserved'], ['hooli', 'seen']])
  })

  it('links each host of this machine through its override endpoint, which clears an override left there', () => {
    const model = describeSwitcher({ data: response(), location, snapshot: snapshot() })
    expect(ways(model, 'globex')).toEqual([
      ['globex.localhost', 'link', 'http://globex.localhost:3000/__tenancy/override?clear&to=%2Fdashboard'],
    ])
    expect(ways(model, null)).toEqual([
      ['localhost', 'link', 'http://localhost:3000/__tenancy/override?clear&to=%2Fdashboard'],
      ['www.localhost', 'link', 'http://www.localhost:3000/__tenancy/override?clear&to=%2Fdashboard'],
    ])
    expect(ways(model, 'hooli')).toEqual([['hooli.localhost', 'link', 'http://hooli.localhost:3000/__tenancy/override?clear&to=%2Fdashboard']])
  })

  it('opens a custom domain through the override on the host the tab is on', () => {
    const model = describeSwitcher({ data: response(), location, snapshot: snapshot() })
    expect(ways(model, 'acme')).toContainEqual(['acme.io', 'override', 'http://acme.localhost:3000/__tenancy/override?host=acme.io&to=%2Fdashboard'])
  })

  it('links directly while the override is off, and cannot open a host of another machine', () => {
    const model = describeSwitcher({ data: response({ override: { enabled: false, current: null } }), location, snapshot: snapshot() })
    expect(ways(model, 'acme')).toEqual([
      ['acme.localhost', 'link', 'http://acme.localhost:3000/dashboard'],
      ['acme.io', null, null],
    ])
    expect(model.overrideEnabled).toBe(false)
  })

  it('expands primary and alias labels under every root and respects exact ownership of the bare root', () => {
    const data = response({
      options: { ...response().options, rootDomains: ['localhost', 'example.com'] },
      tenants: [
        { id: 'Org_1', addresses: [{ subdomain: 'shop' }, { subdomain: 'old' }, { domain: 'other.test' }] },
        { id: 'Org_2', addresses: [{ domain: 'example.com' }] },
      ],
    })
    const model = describeSwitcher({ data, location, snapshot: snapshot({
      ...acme, tenantId: 'Org_1', host: 'shop.example.com', rootDomain: 'example.com', subdomain: 'shop',
      address: { subdomain: 'shop' }, overridden: { host: location.hostname },
    }) })
    expect(model.rows[1]!.ways.map(way => [way.label, way.role, way.current])).toEqual([
      ['shop.localhost', 'primary', false], ['shop.example.com', 'primary', true],
      ['old.localhost', 'alias', false], ['old.example.com', 'alias', false], ['other.test', 'alias', false],
    ])
    expect(ways(model, null)?.map(way => way[0])).toEqual(['localhost', 'www.localhost', 'www.example.com'])
    expect(ways(model, 'Org_2')?.[0]?.[0]).toBe('example.com')
    expect(model.rows.find(item => item.source === 'reserved')?.ways.map(way => way.label)).toEqual(['admin.localhost', 'admin.example.com'])
  })

  it('uses the declared labels and omits the implicit ID when replaced', () => {
    const data = response({ tenants: [{ id: 'acme', addresses: [{ subdomain: 'shop' }, { subdomain: 'old' }] }] })
    const model = describeSwitcher({ data, location, snapshot: snapshot() })
    expect(ways(model, 'acme')?.map(way => way[0])).toEqual(['shop.localhost', 'old.localhost'])
  })

  it('leaves out the subdomain of an id that is no DNS label', () => {
    const model = describeSwitcher({ data: response({ tenants: [{ id: 'Acme Corp', addresses: [{ domain: 'a.test' }] }] }), location, snapshot: snapshot() })
    expect(ways(model, 'Acme Corp')?.map(way => way[0])).toEqual(['a.test'])
  })

  it('lists exact addresses in declaration order', () => {
    const model = describeSwitcher({ data: response({ tenants: [{ id: 'umbrella', addresses: [{ domain: 'umbrella.test' }, { domain: 'umbrella.dev' }] }] }), location, snapshot: snapshot() })
    expect(model.rows.filter(row => row.source === 'tenants').map(row => [row.id, row.ways.filter(way => way.kind === 'customDomain').map(way => way.label)])).toEqual([['umbrella', ['umbrella.test', 'umbrella.dev']]])
  })

  it('opens a seen tenant the way it was resolved, once for each way', () => {
    const data = response({
      seen: [
        { tenantId: 'hooli', source: 'lookup', host: 'shop.localhost' },
        { tenantId: 'hooli', source: 'lookup', host: 'hooli.localhost' },
        { tenantId: 'umbrella', source: 'lookup', host: 'umbrella.test' },
        { tenantId: 'acme', source: 'lookup', host: 'acme.localhost' },
      ],
    })
    const model = describeSwitcher({ data, location, snapshot: snapshot() })
    expect(ways(model, 'hooli')).toEqual([
      ['shop.localhost', 'link', 'http://shop.localhost:3000/__tenancy/override?clear&to=%2Fdashboard'],
      ['hooli.localhost', 'link', expect.any(String)],
    ])
    expect(ways(model, 'umbrella')).toEqual([['umbrella.test', 'override', 'http://acme.localhost:3000/__tenancy/override?host=umbrella.test&to=%2Fdashboard']])
    // A tenant the options list is listed once, with its own ways.
    expect(model.rows.filter(row => row.id === 'acme')).toHaveLength(1)
  })

  it('compares the page with the observed owner of the simulated host only', () => {
    const host = 'shop.test'
    const page = snapshot({
      state: 'tenant', tenantId: 'first', host, source: 'lookup', address: { domain: host },
      isPrimary: true, overridden: { host: 'acme.localhost' },
    })
    const seen = { tenantId: 'second', source: 'lookup' as const, host }
    const data = response({ seen: [seen] })
    expect(describeSwitcher({ data, location, snapshot: page }).mismatch).toEqual({ host, pageId: 'first', seenId: 'second' })
    expect(describeSwitcher({ data, location, snapshot: null }).mismatch).toBeNull()
    expect(describeSwitcher({ data, location, snapshot: snapshot(null) }).mismatch).toBeNull()
    for (const observations of [[], [{ ...seen, host: 'other.test' }], [{ ...seen, tenantId: 'first' }]]) {
      const data = response({ seen: observations })
      expect(describeSwitcher({ data, location, snapshot: page }).mismatch).toBeNull()
    }
  })

  it('compares a lookup alias with observations of that alias', () => {
    const host = 'alias.localhost'
    const page = snapshot({ state: 'tenant', tenantId: 'first', host, source: 'lookup', address: { domain: host }, isPrimary: false })
    const data = response({ seen: [
      { tenantId: 'first', host: 'primary.localhost', source: 'lookup' },
      { tenantId: 'second', host, source: 'lookup' },
    ] })
    const model = describeSwitcher({ data, location, snapshot: page })
    expect(model.mismatch).toEqual({ host, pageId: 'first', seenId: 'second' })
    expect(model.rows.flatMap(row => row.ways).some(way => way.current)).toBe(false)
  })

  it('ignores observations with a configured host or tenant ID', () => {
    const host = 'shop.localhost'
    const page = snapshot({ state: 'tenant', tenantId: 'first', host, source: 'lookup', address: { domain: host }, isPrimary: true })
    const data = response({ seen: [
      { tenantId: 'second', host: acme.host, source: 'lookup' },
      { tenantId: 'globex', host, source: 'lookup' },
    ] })
    for (const current of [snapshot(acme), page]) {
      const model = describeSwitcher({ data, location, snapshot: current })
      expect(model.mismatch).toBeNull()
      expect(model.rows.some(row => row.source === 'seen')).toBe(false)
    }
  })

  it.each([
    { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' },
    { state: 'reserved', tenantId: null, host: 'admin.localhost', rootDomain: 'localhost', subdomain: 'admin' },
    { state: 'unknown', tenantId: null, host: 'shop.localhost', reason: 'no-match' },
  ] as const)('shows no mismatch for a page with state $state', (tenancy) => {
    const data = response({ seen: [{ tenantId: 'second', host: tenancy.host, source: 'lookup' }] })
    expect(describeSwitcher({ data, location, snapshot: snapshot(tenancy) }).mismatch).toBeNull()
  })

  it('marks the tenant and the way of the page', () => {
    const model = describeSwitcher({ data: response(), location, snapshot: snapshot() })
    expect(model.rows.filter(row => row.current).map(row => row.id)).toEqual(['acme'])
    expect(model.rows.flatMap(row => row.ways).filter(way => way.current).map(way => way.label)).toEqual(['acme.localhost'])
  })

  it('marks the apex and a custom domain under the override', () => {
    let model = describeSwitcher({ data: response(), location: { ...location, hostname: 'localhost' }, snapshot: snapshot({ state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' }) })
    expect(model.rows.filter(row => row.current).map(row => row.id)).toEqual([null])
    expect(model.rows[0]!.ways[0]!.current).toBe(true)

    const overridden: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'acme.io', source: 'static', address: { domain: 'acme.io' }, isPrimary: true, overridden: { host: 'globex.localhost' } }
    model = describeSwitcher({ data: response(), location: { ...location, hostname: 'globex.localhost' }, snapshot: snapshot(overridden) })
    expect(model.rows.flatMap(row => row.ways).filter(way => way.current).map(way => way.label)).toEqual(['acme.io'])
  })

  it('keeps the path of the page, and opens the home page without a snapshot', () => {
    expect(describeSwitcher({ data: response(), location, snapshot: snapshot(acme, '/settings/help') })).toMatchObject({ path: '/settings/help', keepsPath: true })
    const model = describeSwitcher({ data: response(), location, snapshot: null })
    expect(model).toMatchObject({ path: '/', keepsPath: false })
    expect(model.rows.some(row => row.current)).toBe(false)
    expect(ways(model, 'globex')![0]![2]).toBe('http://globex.localhost:3000/__tenancy/override?clear&to=%2F')
  })

  it('puts every URL below the base URL', () => {
    const model = describeSwitcher({ data: response({ baseURL: '/app/' }), location, snapshot: snapshot() })
    expect(ways(model, 'globex')).toEqual([
      ['globex.localhost', 'link', 'http://globex.localhost:3000/app/__tenancy/override?clear&to=%2Fapp%2Fdashboard'],
    ])
  })

  it('leaves the port out when the app has none', () => {
    const model = describeSwitcher({ data: response(), location: { ...location, port: '' }, snapshot: snapshot() })
    expect(ways(model, 'globex')![0]![2]).toBe('http://globex.localhost/__tenancy/override?clear&to=%2Fdashboard')
  })

  it('describes the override of this host with a link that clears it and stays on the page', () => {
    const overridden: Tenancy = { state: 'tenant', tenantId: 'globex', host: 'globex.localhost', source: 'static', address: { subdomain: 'globex' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'globex', overridden: { host: 'acme.localhost' } }
    const model = describeSwitcher({ data: response({ override: { enabled: true, current: { host: 'globex.localhost' } } }), location, snapshot: snapshot(overridden) })
    expect(model.override).toEqual({
      text: 'This browser resolves acme.localhost as globex.localhost, through the development override.',
      clearHref: 'http://acme.localhost:3000/__tenancy/override?clear&to=%2Fdashboard',
    })
    expect(describeSwitcher({ data: response(), location, snapshot: snapshot() }).override).toBeNull()
  })

  it('lists no apex without a root domain', () => {
    const model = describeSwitcher({ data: response({ options: { ...response().options, rootDomains: [] }, tenants: [{ id: 'acme', addresses: [{ domain: 'acme.io' }] }], seen: [] }), location, snapshot: snapshot() })
    expect(model.rows.map(row => [row.id, ways(model, row.id)])).toEqual([['acme', [['acme.io', 'override', expect.any(String)]]]])
  })
})

describe('openFreeHost', () => {
  const data = response()
  const model = describeSwitcher({ data, location, snapshot: snapshot() })

  it('links a host of this machine, with the path of the page', () => {
    expect(openFreeHost(model, { host: ' Hooli.localhost:3000 ' }, data, location)).toEqual({ via: 'link', href: 'http://hooli.localhost:3000/__tenancy/override?clear&to=%2Fdashboard' })
  })

  it('opens any other host through the override on this host', () => {
    expect(openFreeHost(model, { host: 'umbrella.test' }, data, location)).toEqual({ via: 'override', href: 'http://acme.localhost:3000/__tenancy/override?host=umbrella.test&to=%2Fdashboard' })
  })

  it('refuses what is not a host', () => {
    for (const host of ['https://acme.io', 'acme.io/pricing', 'user@acme.io', 'acme io', '-acme.io'])
      expect(openFreeHost(model, { host }, data, location), host).toEqual({ error: expect.stringContaining('is not a host name') })
    expect(openFreeHost(model, { host: '  ' }, data, location)).toEqual({ error: 'Type a host, such as acme.localhost or acme.io.' })
  })

  it('cannot open a host of another machine while the override is off', () => {
    const off = response({ override: { enabled: false, current: null } })
    const offModel = describeSwitcher({ data: off, location, snapshot: snapshot() })
    expect(openFreeHost(offModel, { host: 'umbrella.test' }, off, location)).toEqual({ error: expect.stringContaining('devOverride is false') })
    expect(openFreeHost(offModel, { host: 'hooli.localhost' }, off, location)).toEqual({ via: 'link', href: 'http://hooli.localhost:3000/dashboard' })
  })
})

describe('loadTenants', () => {
  it('asks the endpoint next to the tab', () => {
    expect(getTenantsURL('http://acme.localhost:3000/app/__tenancy/devtools/')).toBe('http://acme.localhost:3000/app/__tenancy/tenants')
  })

  it('gives the answer, or why there is none', async () => {
    const answer = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }) as Response)
    expect(await loadTenants('/x', answer(response()))).toEqual(response())
    expect(await loadTenants('/x', answer({ ...response(), version: 0 }))).toBe('version')
    expect(await loadTenants('/x', answer(null, false))).toBe('unreachable')
    expect(await loadTenants('/x', answer({ requests: [] }))).toBe('unreachable')
    expect(await loadTenants('/x', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))).toBe('unreachable')
  })
})
