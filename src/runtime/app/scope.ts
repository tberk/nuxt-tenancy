import { createError, getRouteRules, useError, useNuxtApp } from '#app'
import type { NuxtError } from '#app'
import type { RouteLocationNormalized } from 'vue-router'
import type { DevtoolsScopeSourceName } from '../shared/devtools'
import { getRuleScope, isInScope, isTenancyScope, warnInvalidScope } from '../shared/scope'
import { useDocumentTenancy } from './state'

/** Hydrate the server error itself. Its underlying page is checked on clear. */
export async function getScopeError(to: RouteLocationNormalized): Promise<NuxtError | undefined> {
  const app = useNuxtApp()
  const binding = useDocumentTenancy()
  binding.enter(to)
  if (import.meta.client && app.isHydrating && app.payload.serverRendered && useError().value)
    return
  // A single prerender can be served at both /page and /page/. Nuxt
  // keeps the displayed slash in the router but the built path in the payload.
  const shared = import.meta.prerender || (app.isHydrating && app.payload.serverRendered && !!app.payload.prerenderedAt
    && to.path.replace(/\/$/, '') === app.payload.path?.replace(/\/$/, ''))
  if (import.meta.client && !shared && !binding.ignored(to.path) && !binding.mock)
    await binding.ready()
  return app.runWithContext(() => findScopeError(to, shared))
}

/** A source of a route's scope and the scope it sets, which may be invalid. */
export interface RouteScope {
  source: DevtoolsScopeSourceName
  scope: unknown
}

/**
 * The scopes a route has, in the order they are checked: the one its
 * `tenancy` route rules give it, then the one its page sets. Sources that set
 * none are left out. The check and the DevTools tab both read them here.
 */
export function getRouteScopes(to: Pick<RouteLocationNormalized, 'path' | 'meta'>): RouteScope[] {
  const scopes: RouteScope[] = [
    { source: 'rule', scope: getRuleScope(getRouteRules({ path: to.path }).appMiddleware) },
    { source: 'page', scope: to.meta.tenancy },
  ]
  return scopes.filter(({ source, scope }) => source === 'page' ? Object.hasOwn(to.meta, 'tenancy') : scope !== undefined)
}

/** {@link getScopeError}, also while an error page hydrates. */
export function findScopeError(to: RouteLocationNormalized, shared = false): NuxtError | undefined {
  const { ignored, bootstrap, mock } = useDocumentTenancy()
  const skipped = shared || ignored(to.path) || (mock && bootstrap.value.status === 'skipped')
  const tenancy = !skipped && bootstrap.value.status === 'resolved' ? bootstrap.value.state.tenancy : null
  if (!skipped && !tenancy)
    return createError({ status: 503, statusText: 'Tenancy unavailable', fatal: true })

  const pageScope: unknown = to.meta.tenancy
  const scopes = getRouteScopes(to)
    .map(({ scope }) => scope)
    .filter(scope => scope !== 'any')
  if (!scopes.length)
    return

  // The build reads a scope that is written out in the page and fails on an
  // invalid one. A value it cannot read, such as a variable, is only known
  // here, where the page would otherwise be a 404 that nothing explains.
  if (!isTenancyScope(pageScope) && scopes.includes(pageScope)) {
    warnInvalidScope(`The page meta "tenancy" of "${to.matched.at(-1)?.path ?? to.path}"`, pageScope)
    return pageNotFound(to.path, import.meta.client)
  }

  // An intentional skip permits only a public page. Both inherited page
  // metadata and the effective rule must independently allow this host.
  if (tenancy && scopes.every(scope => isInScope(scope, tenancy)))
    return

  return pageNotFound(to.path, import.meta.client)
}

/** The query and fragment can contain private values. Keep only the route path. */
function pageNotFound(path: string, fatal: boolean): NuxtError {
  return createError({
    fatal,
    status: 404,
    statusText: `Page not found: ${path}`,
    data: { path },
  })
}
