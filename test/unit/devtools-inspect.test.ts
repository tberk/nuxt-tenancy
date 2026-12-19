import { describe, expect, it } from 'vitest'
import { describeOverride, describeRoute, describeState, formatValue, getPublicRows, getResolutionRows } from '../../client/src/inspect'
import type { DevtoolsRoute, DevtoolsScopeSource, DevtoolsSnapshot } from '../../src/runtime/shared/devtools'
import type { Tenancy } from '../../src/runtime/shared/types'

const acme: Tenancy = { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' }
const apex: Tenancy = { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' }
const admin: Tenancy = { state: 'reserved', tenantId: null, host: 'admin.localhost', rootDomain: 'localhost', subdomain: 'admin' }
const unknown: Tenancy = { state: 'unknown', tenantId: null, host: 'initech.localhost', reason: 'no-match', rootDomain: 'localhost', subdomain: 'initech' }

function snapshot(tenancy: Tenancy | null | undefined, rest: Partial<DevtoolsSnapshot> = {}): DevtoolsSnapshot {
  return {
    bootstrap: tenancy === undefined ? 'pending' : tenancy === null ? 'skipped' : 'resolved',
    state: !tenancy
      ? null
      : { tenant: tenancy?.state === 'tenant' ? { id: tenancy.tenantId, public: { name: 'Acme', color: '#e11d48' } as never } : null, tenancy },
    route: null,
    error: null,
    ...rest,
  }
}

function scope(source: DevtoolsScopeSource['source'], value: string, inScope: boolean | null, valid = true): DevtoolsScopeSource {
  return { source, scope: value, valid, inScope }
}

function route(scopes: DevtoolsScopeSource[], rest: Partial<DevtoolsRoute> = {}): DevtoolsRoute {
  return { path: '/dashboard', matched: true, scopes, inScope: scopes.some(item => item.inScope === null) ? null : scopes.every(item => item.inScope), ...rest }
}

describe('describeState', () => {
  it('is pending while the app has no state', () => {
    expect(describeState(snapshot(undefined))).toMatchObject({ kind: 'pending', label: 'Pending', tone: 'muted' })
  })

  it('offers a retry after bootstrap failure', () => {
    const summary = describeState(snapshot(undefined, { bootstrap: 'failed' }))
    expect(summary).toMatchObject({ kind: 'failed', tone: 'bad' })
    expect(summary.text).toContain('Reload')
  })

  it('is skipped for a state without a resolution', () => {
    const summary = describeState(snapshot(null))
    expect(summary).toMatchObject({ kind: 'skipped', label: 'Skipped' })
    expect(summary.text).toContain('ignorePaths')
  })

  it('names the tenant, its host and its source', () => {
    const summary = describeState(snapshot(acme))
    expect(summary).toMatchObject({ kind: 'tenant', label: 'Tenant', tone: 'ok' })
    expect(summary.text).toBe('acme.localhost belongs to acme (static).')
  })

  it('explains the apex, on the root domain and on an apex subdomain', () => {
    expect(describeState(snapshot(apex))).toMatchObject({ kind: 'apex', label: 'Apex', text: 'localhost is a root domain. It is the apex, which has no tenant.' })
    const www = describeState(snapshot({ ...apex, host: 'www.localhost', subdomain: 'www' }))
    expect(www.kind).toBe('apex')
    expect(www.text).toContain('www.localhost is in apexSubdomains of localhost')
  })

  it('explains a reserved subdomain, which is not the apex', () => {
    const summary = describeState(snapshot(admin))
    expect(summary).toMatchObject({ kind: 'reserved', label: 'Reserved subdomain', tone: 'warn' })
    expect(summary.text).toContain('admin.localhost is in reservedSubdomains')
    expect(summary.text).toContain('unscoped routes')
  })

  it('explains which routes an unmatched host can open in continue mode', () => {
    const summary = describeState(snapshot(unknown))
    expect(summary).toMatchObject({ kind: 'unknown', label: 'Unknown host', tone: 'bad' })
    expect(summary.text).toContain('No tenant matches initech.localhost')
    expect(summary.text).toContain('404 by default')
    expect(summary.text).toContain('unknownHost: \'continue\'')
    expect(summary.text).toContain('unscoped routes and routes with scope \'any\'')
  })

  it('explains that malformed requests skip lookup even in continue mode', () => {
    const summary = describeState(snapshot({ state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }))
    expect(summary.text).toContain('skips lookup')
    expect(summary.text).toContain('404 even with unknownHost: \'continue\'')
  })
})

describe('describeOverride', () => {
  it('is null without an override', () => {
    expect(describeOverride(snapshot(acme))).toBeNull()
    expect(describeOverride(snapshot(undefined))).toBeNull()
  })

  it('names the host the request was made to', () => {
    expect(describeOverride(snapshot({ ...acme, overridden: { host: 'localhost' } }))).toContain('on localhost')
  })
})

describe('getResolutionRows', () => {
  const values = (tenancy: Tenancy | null | undefined) => Object.fromEntries(getResolutionRows(snapshot(tenancy)).map(row => [row.key, row.value]))

  it('is empty until the host is resolved', () => {
    expect(getResolutionRows(snapshot(undefined))).toEqual([])
    expect(getResolutionRows(snapshot(null))).toEqual([])
  })

  it('lists every field of a tenant, set or not', () => {
    expect(values(acme)).toEqual({ state: 'tenant', tenant: 'acme', source: 'static', address: '{"subdomain":"acme"}', isPrimary: 'Yes', host: 'acme.localhost', rootDomain: 'localhost', subdomain: 'acme' })
  })

  it('leaves the fields of a tenant empty on the apex', () => {
    expect(values(apex)).toEqual({ state: 'apex', tenant: null, source: null, address: null, isPrimary: null, host: 'localhost', rootDomain: 'localhost', subdomain: null })
  })

  it('adds the reason of an unknown host', () => {
    expect(values(unknown)).toMatchObject({ state: 'unknown', host: 'initech.localhost', rootDomain: 'localhost', subdomain: 'initech', reason: 'no-match' })
  })

  it('adds the requested host under the override', () => {
    expect(values({ ...acme, host: 'acme.io', overridden: { host: 'localhost' } })).toMatchObject({ host: 'acme.io', overridden: 'localhost' })
  })
})

describe('describeRoute', () => {
  it('lists every source of a route with no scope', () => {
    const summary = describeRoute(snapshot(acme, { route: route([], { path: '/' }) }))
    expect(summary).toMatchObject({ kind: 'open', label: 'No scope', path: '/', note: null })
    expect(summary.rows.map(row => [row.label, row.scope, row.result])).toEqual([
      ['Route rule', null, 'Not set'],
      ['Page meta', null, 'Not set'],
    ])
  })

  it('reports a route inside every scope', () => {
    const summary = describeRoute(snapshot(acme, { route: route([scope('rule', 'tenant', true), scope('page', 'tenant', true)]) }))
    expect(summary).toMatchObject({ kind: 'in', label: 'In scope', tone: 'ok' })
    expect(summary.text).toContain('This host is a tenant')
    expect(summary.rows.map(row => row.result)).toEqual(['Includes this host', 'Includes this host'])
  })

  it('names the source that excludes the host', () => {
    const summary = describeRoute(snapshot(apex, { route: route([scope('page', 'tenant', false)]) }))
    expect(summary).toMatchObject({ kind: 'out', label: 'Out of scope', tone: 'bad' })
    expect(summary.text).toBe('This host is the apex, and the page meta scopes the route to \'tenant\'. The host gets a 404.')
    expect(summary.rows.map(row => [row.source, row.result, row.tone])).toEqual([
      ['rule', 'Not set', 'muted'],
      ['page', 'Excludes this host', 'bad'],
    ])
  })

  it('names both sources when each excludes the host, and only those', () => {
    const both = describeRoute(snapshot(admin, { route: route([scope('rule', 'tenant', false), scope('page', 'apex', false)]) }))
    expect(both.text).toBe('This host is a reserved subdomain, and the route rule scopes the route to \'tenant\' and the page meta scopes the route to \'apex\'. The host gets a 404.')
    const one = describeRoute(snapshot(acme, { route: route([scope('rule', 'tenant', true), scope('page', 'apex', false)]) }))
    expect(one.text).toContain('This host is a tenant, and the page meta scopes the route to \'apex\'.')
    expect(one.text).not.toContain('route rule')
  })

  it('reports a value that is not a scope', () => {
    const summary = describeRoute(snapshot(acme, { route: route([scope('page', '{"only":"tenant"}', false, false)]) }))
    expect(summary.kind).toBe('out')
    expect(summary.text).toContain('the page meta sets {"only":"tenant"}, which is not a scope')
    expect(summary.rows[1]).toMatchObject({ tone: 'bad', result: 'Not a scope, so no host gets the route' })
  })

  it('distinguishes skipped and failed bootstrap from an open route', () => {
    expect(describeRoute(snapshot(null, { route: route([]) })).label).toBe('Skipped')
    expect(describeRoute(snapshot(undefined, { bootstrap: 'failed', route: route([]) })).label).toBe('Not checked')
  })

  it('checks nothing while the host is not resolved', () => {
    const summary = describeRoute(snapshot(undefined, { route: route([scope('page', 'tenant', null)]) }))
    expect(summary).toMatchObject({ kind: 'unchecked', label: 'Not checked', tone: 'muted' })
    expect(summary.rows[1]!.result).toBe('Not checked')
  })

  it('keeps a source it does not know, after the ones it does', () => {
    const summary = describeRoute(snapshot(acme, { route: route([scope('group' as never, 'tenant', true)]) }))
    expect(summary.rows.map(row => row.label)).toEqual(['Route rule', 'Page meta', 'group'])
  })

  it('is unavailable behind an error that names no path', () => {
    const summary = describeRoute(snapshot(acme, { error: { status: 500 } }))
    expect(summary).toMatchObject({ kind: 'unavailable', label: 'Unavailable', path: null, rows: [] })
    expect(summary.text).toContain('A 500 error page is up')
  })

  it('explains the 404 of a route outside its scope', () => {
    const summary = describeRoute(snapshot(acme, { route: route([scope('rule', 'apex', false)], { path: '/pricing' }), error: { status: 404 } }))
    expect(summary).toMatchObject({ kind: 'out', path: '/pricing' })
    expect(summary.note).toBe('A 404 error page is up. This is the route that the path of the error matches.')
  })

  it('says so when no page matches the path of a 404', () => {
    const summary = describeRoute(snapshot(acme, { route: route([], { path: '/nope', matched: false }), error: { status: 404 } }))
    expect(summary.note).toContain('no page does, which is a 404 on every host')
  })

  it('says so when the scopes do not explain a 404', () => {
    const summary = describeRoute(snapshot(acme, { route: route([scope('page', 'tenant', true)]), error: { status: 404 } }))
    expect(summary.kind).toBe('in')
    expect(summary.note).toContain('Its scopes do not explain the error')
  })
})

describe('the public data', () => {
  it('is null without a tenant', () => {
    expect(getPublicRows(snapshot(apex))).toBeNull()
    expect(getPublicRows(snapshot(undefined))).toBeNull()
  })

  it('lists the fields as text', () => {
    expect(getPublicRows(snapshot(acme))).toEqual([
      { key: 'name', label: 'name', value: 'Acme' },
      { key: 'color', label: 'color', value: '#e11d48' },
    ])
  })

  it('is empty for a tenant without public data', () => {
    expect(getPublicRows({ bootstrap: 'resolved', state: { tenant: { id: 'acme', public: {} }, tenancy: acme }, route: null, error: null })).toEqual([])
  })

  it('keeps text as it is and writes anything else as JSON', () => {
    expect(formatValue('<b>Acme</b>')).toBe('<b>Acme</b>')
    expect(formatValue(3)).toBe('3')
    expect(formatValue(null)).toBe('null')
    expect(formatValue({ theme: { dark: true }, tags: ['a'] })).toBe('{"theme":{"dark":true},"tags":["a"]}')
    expect(formatValue(undefined)).toBe('undefined')
  })
})
