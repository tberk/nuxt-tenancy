import { useRequestEvent } from '#app'
import type { RouteLocationNormalized } from 'vue-router'
import { DEVTOOLS_REPORT_KEY } from '../shared/devtools'
import type { DevtoolsScopeReport, DevtoolsScopeSource } from '../shared/devtools'
import { isInScope, isTenancyScope } from '../shared/scope'
import type { Tenancy } from '../shared/types'
import { getRouteScopes } from './scope'
import { useTenancyState } from './state'

/**
 * The scopes of a route as the DevTools tab shows them: each source that sets
 * one, in the order they are checked, and whether the host is inside it.
 */
export function describeRouteScopes(route: Pick<RouteLocationNormalized, 'path' | 'meta'>, tenancy: Tenancy | null): DevtoolsScopeSource[] {
  return getRouteScopes(route).map(({ source, scope }) => ({
    source,
    scope: toScopeText(scope),
    valid: isTenancyScope(scope),
    inScope: tenancy ? isInScope(scope, tenancy) : null,
  }))
}

/**
 * Tells the server which scopes the route of a server render has, in `nuxt
 * dev` with DevTools, for the Requests view of the Tenancy tab: the scope of
 * a page is known to the app alone. Does nothing for a request the server
 * does not record.
 */
export function reportRouteScopes(to: Pick<RouteLocationNormalized, 'path' | 'meta'>): void {
  const report = (useRequestEvent()?.context as Record<string, unknown> | undefined)?.[DEVTOOLS_REPORT_KEY]
  if (typeof report === 'function')
    (report as DevtoolsScopeReport)(describeRouteScopes(to, useTenancyState().value?.tenancy ?? null))
}

/** Any value as text: page meta can hold what JSON cannot, such as a BigInt or a cycle. */
function toScopeText(scope: unknown): string {
  if (typeof scope === 'string')
    return scope
  try {
    return JSON.stringify(scope) ?? String(scope)
  }
  catch {
    return String(scope)
  }
}
