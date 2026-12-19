import { describe, expect, it } from 'vitest'
import type { RouteLocationNormalized, Router } from 'vue-router'
import { toSnapshot } from '../../src/runtime/app/devtools'
import type { TenancyState } from '../../src/runtime/shared/types'

function route(tenancy: unknown): RouteLocationNormalized {
  return { path: '/', meta: { tenancy }, matched: [{}] } as unknown as RouteLocationNormalized
}

/** A router that knows the page `/pricing`, scoped to the apex by its meta. */
const router = {
  resolve: (path: string) => {
    if (path.startsWith('/bad'))
      throw new Error('Cannot resolve')
    const pathname = path.replace(/[?#].*$/, '')
    return { path: pathname, meta: pathname === '/pricing' ? { tenancy: 'apex' } : {}, matched: pathname === '/pricing' ? [{}] : [] }
  },
} as unknown as Pick<Router, 'resolve'>

const acme: TenancyState = {
  tenant: { id: 'acme', public: {} },
  tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' },
}

describe('the DevTools snapshot', () => {
  it('projects only id and public even if a tenant carries extra server fields', () => {
    const tenant = { ...acme.tenant!, private: { plan: 'secret-plan' }, site: { name: 'SEO' } }
    const result = toSnapshot({ ...acme, tenant }, route('tenant'), null)
    expect(result.state).toEqual(acme)
    expect(Object.isFrozen(result.state?.tenant?.public)).toBe(true)
    expect(Object.isFrozen(tenant.public)).toBe(false)
  })

  it('keeps a page scope that is not a scope, as text', () => {
    expect(toSnapshot(null, route({ only: 'tenant' }), null).route?.scopes).toEqual([
      { source: 'page', scope: '{"only":"tenant"}', valid: false, inScope: null },
    ])
  })

  it('keeps a page scope that JSON cannot hold', () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(toSnapshot(null, route(10n), null).route?.scopes[0]).toMatchObject({ scope: '10', valid: false })
    expect(toSnapshot(null, route(cycle), null).route?.scopes[0]).toMatchObject({ scope: '[object Object]', valid: false })
    expect(toSnapshot(null, route(() => 'tenant'), null).route?.scopes[0]?.valid).toBe(false)
  })

  it('says whether a page matches the route', () => {
    expect(toSnapshot(null, route('tenant'), null).route?.matched).toBe(true)
    expect(toSnapshot(null, { path: '/nope', meta: {}, matched: [] }, null).route?.matched).toBe(false)
  })

  it('hides the route behind an error page that names no path', () => {
    expect(toSnapshot(null, route('tenant'), { statusCode: 404 }, router)).toEqual({ bootstrap: 'pending', state: null, route: null, error: { status: 404 } })
    expect(toSnapshot(null, route('tenant'), { status: 500, data: { path: '/pricing' } }, router).route).toBeNull()
  })

  it('finds the route of a 404 by the path of the error, not by the current route', () => {
    // The router is still on the page before: the one the visitor left.
    const snapshot = toSnapshot(acme, route(undefined), { status: 404, data: { path: '/pricing?plan=pro#top' } }, router)
    expect(snapshot.error).toEqual({ status: 404 })
    expect(snapshot.route).toEqual({
      path: '/pricing',
      matched: true,
      scopes: [{ source: 'page', scope: 'apex', valid: true, inScope: false }],
      inScope: false,
    })
  })

  it('finds no page for the path of a 404 that matches none', () => {
    expect(toSnapshot(acme, route('tenant'), { status: 404, data: { path: '/nope' } }, router).route).toEqual({ path: '/nope', matched: false, scopes: [], inScope: true })
  })

  it('hides the route of a 404 whose path the router cannot use', () => {
    for (const path of ['/bad', 'pricing', '//evil.test/pricing', 404, null])
      expect(toSnapshot(acme, route('tenant'), { status: 404, data: { path } }, router).route, String(path)).toBeNull()
    expect(toSnapshot(acme, route('tenant'), { status: 404, data: null }, router).route).toBeNull()
    expect(toSnapshot(acme, route('tenant'), { status: 404, data: { path: '/pricing' } }).route).toBeNull()
  })
})
