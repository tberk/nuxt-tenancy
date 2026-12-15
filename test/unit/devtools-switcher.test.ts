// @vitest-environment happy-dom
// The view asks the dev server from a page, so the file runs with a DOM.
import { describe, expect, it, vi } from 'vitest'
import { describeSwitcher, getTenantsURL, isLocalHost, joinTargetPath, loadTenants, openFreeHost, pickRootDomain } from '../../client/src/switcher'
import type { AppLocation, SwitchModel } from '../../client/src/switcher'
import type { DevtoolsSnapshot, DevtoolsTenantsResponse } from '../../src/runtime/shared/devtools'
import type { Tenancy } from '../../src/runtime/shared/types'

const location: AppLocation = { protocol: 'http:', hostname: 'acme.localhost', port: '3000' }

function response(rest: Partial<DevtoolsTenantsResponse> = {}): DevtoolsTenantsResponse {
  return {
    version: 1,
    baseURL: '/',
    host: 'acme.localhost',
    options: { resolvers: ['customDomain', 'subdomain', 'lookup', 'path'], rootDomains: ['localhost'], apexSubdomains: ['www'], reservedSubdomains: ['admin'], tenantHeader: 'x-tenant-id' },
    tenants: ['acme', 'globex'],
    customDomains: [{ host: 'acme.io', tenantId: 'acme' }],
    seen: [{ tenantId: 'hooli', resolver: 'lookup', host: 'hooli.localhost', pathPrefix: null }],
    override: { enabled: true, current: null },
    ...rest,
  }
}

const acme: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', resolver: 'subdomain', rootDomain: 'localhost', subdomain: 'acme' }

function snapshot(tenancy: Tenancy | null = acme, path: string | null = '/dashboard'): DevtoolsSnapshot {
  return {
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
  it('puts the path below the base URL and a tenant\'s prefix', () => {
    expect(joinTargetPath('/', null, '/dashboard')).toBe('/dashboard')
    expect(joinTargetPath('/', null, '/')).toBe('/')
    expect(joinTargetPath('/', '/acme', '/dashboard')).toBe('/acme/dashboard')
    expect(joinTargetPath('/', '/acme', '/')).toBe('/acme')
    expect(joinTargetPath('/app/', '/acme', '/settings/help')).toBe('/app/acme/settings/help')
    expect(joinTargetPath('/app/', null, '/')).toBe('/app/')
  })
})

describe('pickRootDomain', () => {
  it('takes the root domain the page is on, when it is on this machine', () => {
    expect(pickRootDomain(['app.localhost', 'localhost'], 'acme.app.localhost')).toBe('app.localhost')
    expect(pickRootDomain(['example.com', 'localhost'], 'acme.localhost')).toBe('localhost')
  })

  it('takes the first on this machine when the page is on another', () => {
    expect(pickRootDomain(['example.com', 'localhost'], 'acme.io')).toBe('localhost')
  })

  it('takes the page\'s own when none is on this machine, as a page opened through a hosts file is', () => {
    expect(pickRootDomain(['example.com'], 'example.com')).toBe('example.com')
    expect(pickRootDomain(['example.com', 'example.org'], 'acme.example.org')).toBe('example.org')
    expect(pickRootDomain(['example.com'], 'acme.io')).toBe('example.com')
    expect(pickRootDomain([], 'acme.io')).toBeNull()
  })
})

describe('describeSwitcher', () => {
  it('lists the apex, the tenants, then the tenants the dev server saw', () => {
    const model = describeSwitcher({ data: response(), location, snapshot: snapshot() })
    expect(model.rows.map(row => [row.id, row.source])).toEqual([[null, 'apex'], ['acme', 'tenants'], ['globex', 'tenants'], ['hooli', 'seen']])
  })

  it('links each host of this machine through its override endpoint, which clears an override left there', () => {
    const model = describeSwitcher({ data: response(), location, snapshot: snapshot() })
    expect(ways(model, 'globex')).toEqual([
      ['globex.localhost', 'link', 'http://globex.localhost:3000/__tenancy/override?clear&to=%2Fdashboard'],
      ['localhost/globex', 'link', 'http://localhost:3000/__tenancy/override?clear&to=%2Fglobex%2Fdashboard'],
    ])
    expect(ways(model, null)).toEqual([['localhost', 'link', 'http://localhost:3000/__tenancy/override?clear&to=%2Fdashboard']])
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
      ['localhost/acme', 'link', 'http://localhost:3000/acme/dashboard'],
      ['acme.io', null, null],
    ])
    expect(model.overrideEnabled).toBe(false)
  })

  it('takes only the ways of the resolvers that are on', () => {
    const model = describeSwitcher({ data: response({ options: { ...response().options, resolvers: ['subdomain'], rootDomains: ['localhost'], tenantHeader: 'x-tenant-id' } }), location, snapshot: snapshot() })
    expect(ways(model, 'acme')).toEqual([['acme.localhost', 'link', expect.any(String)]])
  })

  it('offers a conflicting host only for the tenant selected by resolver order', () => {
    const data = response({ customDomains: [{ host: 'acme.localhost', tenantId: 'globex' }] })
    const model = describeSwitcher({ data, location, snapshot: snapshot() })
    expect(ways(model, 'acme')?.map(way => way[0])).toEqual(['localhost/acme'])
    expect(ways(model, 'globex')).toContainEqual(['acme.localhost', 'link', expect.any(String)])

    data.options.resolvers = ['subdomain', 'customDomain']
    const reversed = describeSwitcher({ data, location, snapshot: snapshot() })
    expect(ways(reversed, 'acme')?.map(way => way[0])).toEqual(['acme.localhost'])
    expect(ways(reversed, 'globex')?.map(way => way[0])).toEqual(['globex.localhost'])
  })

  it('omits apex, reserved and nested root labels as subdomains but keeps their path links', () => {
    const data = response({ tenants: ['www', 'admin', 'app'], customDomains: [] })
    data.options.rootDomains = ['app.localhost', 'localhost']
    const model = describeSwitcher({ data, location, snapshot: snapshot() })
    for (const id of data.tenants!)
      expect(ways(model, id)?.map(way => way[0])).toEqual([`localhost/${id}`])
  })

  it('opens the apex and header tenant at home when the page path would select globex', () => {
    const data = response({ baseURL: '/app/' })
    data.options.resolvers = ['subdomain', 'path', 'header']
    const input = { data, location, snapshot: snapshot(acme, '/globex/settings') }
    const model = describeSwitcher(input)
    expect(ways(model, null)).toEqual([['localhost', 'link', 'http://localhost:3000/app/__tenancy/override?clear&to=%2Fapp%2F']])
    expect(ways(model, 'acme')).toEqual([
      ['acme.localhost', 'link', 'http://acme.localhost:3000/app/__tenancy/override?clear&to=%2Fapp%2Fglobex%2Fsettings'],
      ['localhost/acme', 'link', 'http://localhost:3000/app/__tenancy/override?clear&to=%2Fapp%2Facme%2Fglobex%2Fsettings'],
      ['x-tenant-id: acme', 'override', 'http://acme.localhost:3000/app/__tenancy/override?host=localhost&header=acme&to=%2Fapp%2F'],
    ])
    expect(model.rows[0]!.ways[0]!.opensHome).toBe(true)
    expect(openFreeHost(model, { host: 'localhost', header: 'acme' }, data, location)).toMatchObject({ href: ways(model, 'acme')![2]![2] })

    data.options.resolvers = ['header', 'path']
    const reversed = describeSwitcher(input)
    expect(ways(reversed, 'acme')).toContainEqual(['x-tenant-id: acme', 'override', expect.stringContaining('to=%2Fapp%2Fglobex%2Fsettings')])
  })

  it('avoids a possible lookup prefix on the apex and keeps a recorded path alias', () => {
    const data = response({ tenants: null, seen: [{ tenantId: 'globex', resolver: 'path', host: 'localhost', pathPrefix: '/team' }] })
    const model = describeSwitcher({ data, location, snapshot: snapshot(acme, '/team/settings') })
    expect(ways(model, null)).toEqual([['localhost', 'link', 'http://localhost:3000/__tenancy/override?clear&to=%2F']])
    expect(ways(model, 'globex')).toEqual([['localhost/team', 'link', 'http://localhost:3000/__tenancy/override?clear&to=%2Fteam%2Fteam%2Fsettings']])
  })

  it('only offers header values accepted by the override and tenant list', () => {
    const data = response({ tenants: ['Acme Corp', 'globex.us'], customDomains: [{ host: 'acme.test', tenantId: 'Acme Corp' }, { host: 'other.test', tenantId: 'other' }] })
    data.options.resolvers = ['customDomain', 'header']
    const model = describeSwitcher({ data, location, snapshot: snapshot() })
    expect(ways(model, 'Acme Corp')?.map(way => way[0])).toEqual(['acme.test'])
    expect(ways(model, 'globex.us')?.map(way => way[0])).toEqual(['x-tenant-id: globex.us'])
    expect(ways(model, 'other')?.map(way => way[0])).toEqual(['other.test'])
    expect(openFreeHost(model, { host: '', header: 'Acme Corp' }, data, location)).toEqual({ error: expect.stringContaining('header') })
  })

  it('leaves out the subdomain and path of an id that is no DNS label', () => {
    const model = describeSwitcher({ data: response({ tenants: ['Acme Corp'], customDomains: [] }), location, snapshot: snapshot() })
    expect(ways(model, 'Acme Corp')).toEqual([])
  })

  it('opens a tenant of the header resolver with its header value on the apex, through the override', () => {
    const data = response({ options: { ...response().options, resolvers: ['subdomain', 'header'], rootDomains: ['localhost'], tenantHeader: 'x-tenant' }, customDomains: [], seen: [] })
    const model = describeSwitcher({ data, location, snapshot: snapshot() })
    expect(ways(model, 'globex')).toEqual([
      ['globex.localhost', 'link', expect.any(String)],
      ['x-tenant: globex', 'override', 'http://acme.localhost:3000/__tenancy/override?host=localhost&header=globex&to=%2Fdashboard'],
    ])
    expect(model.headerResolver).toBe(true)
    expect(model.tenantHeader).toBe('x-tenant')
  })

  it('lists tenants that only customDomains names', () => {
    const model = describeSwitcher({ data: response({ tenants: null, customDomains: [{ host: 'umbrella.test', tenantId: 'umbrella' }, { host: 'umbrella.dev', tenantId: 'umbrella' }] }), location, snapshot: snapshot() })
    expect(model.rows.filter(row => row.source === 'customDomains').map(row => [row.id, row.ways.filter(way => way.kind === 'customDomain').map(way => way.label)])).toEqual([['umbrella', ['umbrella.test', 'umbrella.dev']]])
  })

  it('opens a seen tenant the way it was resolved, once for each way', () => {
    const data = response({
      seen: [
        { tenantId: 'hooli', resolver: 'path', host: 'localhost', pathPrefix: '/hooli' },
        { tenantId: 'hooli', resolver: 'lookup', host: 'hooli.localhost', pathPrefix: null },
        { tenantId: 'umbrella', resolver: 'lookup', host: 'umbrella.test', pathPrefix: null },
        { tenantId: 'acme', resolver: 'lookup', host: 'acme.localhost', pathPrefix: null },
      ],
    })
    const model = describeSwitcher({ data, location, snapshot: snapshot() })
    expect(ways(model, 'hooli')).toEqual([
      ['localhost/hooli', 'link', 'http://localhost:3000/__tenancy/override?clear&to=%2Fhooli%2Fdashboard'],
      ['hooli.localhost', 'link', expect.any(String)],
    ])
    expect(ways(model, 'umbrella')).toEqual([['umbrella.test', 'override', 'http://acme.localhost:3000/__tenancy/override?host=umbrella.test&to=%2Fdashboard']])
    // A tenant the options list is listed once, with its own ways.
    expect(model.rows.filter(row => row.id === 'acme')).toHaveLength(1)
  })

  it('marks the tenant and the way of the page', () => {
    const model = describeSwitcher({ data: response(), location, snapshot: snapshot() })
    expect(model.rows.filter(row => row.current).map(row => row.id)).toEqual(['acme'])
    expect(model.rows.flatMap(row => row.ways).filter(way => way.current).map(way => way.label)).toEqual(['acme.localhost'])
  })

  it('marks a tenant in the path, the apex, and a custom domain under the override', () => {
    const path: Tenancy = { state: 'tenant', tenantId: 'globex', host: 'localhost', resolver: 'path', rootDomain: 'localhost', pathPrefix: '/globex' }
    let model = describeSwitcher({ data: response(), location: { ...location, hostname: 'localhost' }, snapshot: snapshot(path) })
    expect(model.rows.flatMap(row => row.ways).filter(way => way.current).map(way => way.label)).toEqual(['localhost/globex'])

    model = describeSwitcher({ data: response(), location: { ...location, hostname: 'localhost' }, snapshot: snapshot({ state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' }) })
    expect(model.rows.filter(row => row.current).map(row => row.id)).toEqual([null])
    expect(model.rows[0]!.ways[0]!.current).toBe(true)

    const overridden: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'acme.io', resolver: 'customDomain', overridden: { host: 'globex.localhost' } }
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
      ['localhost/globex', 'link', 'http://localhost:3000/app/__tenancy/override?clear&to=%2Fapp%2Fglobex%2Fdashboard'],
    ])
  })

  it('leaves the port out when the app has none', () => {
    const model = describeSwitcher({ data: response(), location: { ...location, port: '' }, snapshot: snapshot() })
    expect(ways(model, 'globex')![0]![2]).toBe('http://globex.localhost/__tenancy/override?clear&to=%2Fdashboard')
  })

  it('describes the override of this host with a link that clears it and stays on the page', () => {
    const overridden: Tenancy = { state: 'tenant', tenantId: 'globex', host: 'localhost', resolver: 'path', rootDomain: 'localhost', pathPrefix: '/globex', overridden: { host: 'acme.localhost' } }
    const model = describeSwitcher({ data: response({ override: { enabled: true, current: { host: 'localhost', header: 'globex' } } }), location, snapshot: snapshot(overridden) })
    expect(model.override).toEqual({
      text: 'This browser resolves acme.localhost as localhost with x-tenant-id: globex, through the development override.',
      clearHref: 'http://acme.localhost:3000/__tenancy/override?clear&to=%2Fglobex%2Fdashboard',
    })
    expect(describeSwitcher({ data: response(), location, snapshot: snapshot() }).override).toBeNull()
  })

  it('lists no apex without a root domain', () => {
    const model = describeSwitcher({ data: response({ options: { ...response().options, resolvers: ['customDomain'], rootDomains: [], tenantHeader: 'x-tenant-id' }, tenants: null, seen: [] }), location, snapshot: snapshot() })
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

  it('opens a header value through the override, with or without a host', () => {
    expect(openFreeHost(model, { host: '', header: 'globex' }, data, location)).toEqual({ via: 'override', href: 'http://acme.localhost:3000/__tenancy/override?header=globex&to=%2Fdashboard' })
    expect(openFreeHost(model, { host: 'localhost', header: 'globex' }, data, location)).toEqual({ via: 'override', href: 'http://acme.localhost:3000/__tenancy/override?host=localhost&header=globex&to=%2Fdashboard' })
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
    expect(await loadTenants('/x', answer({ ...response(), version: 2 }))).toBe('version')
    expect(await loadTenants('/x', answer(null, false))).toBe('unreachable')
    expect(await loadTenants('/x', answer({ requests: [] }))).toBe('unreachable')
    expect(await loadTenants('/x', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))).toBe('unreachable')
  })
})
