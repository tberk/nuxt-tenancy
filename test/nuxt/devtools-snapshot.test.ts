import { describe, expect, it } from 'vitest'
import type { RouteLocationNormalized } from 'vue-router'
import { toSnapshot } from '../../src/runtime/app/devtools'

function route(tenancy: unknown): RouteLocationNormalized {
  return { path: '/', meta: { tenancy } } as unknown as RouteLocationNormalized
}

describe('the DevTools snapshot', () => {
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

  it('hides the route behind an error page', () => {
    expect(toSnapshot(null, route('tenant'), { statusCode: 404 })).toEqual({ state: null, route: null, error: { status: 404 } })
  })
})
