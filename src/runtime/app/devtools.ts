import { watch } from 'vue'
import { defineNuxtPlugin, useError, useRouter } from '#app'
import type { RouteLocationNormalized, Router } from 'vue-router'
import { DEVTOOLS_EVENT, DEVTOOLS_GLOBAL, DEVTOOLS_VERSION } from '../shared/devtools'
import type { DevtoolsHost, DevtoolsRoute, DevtoolsSnapshot } from '../shared/devtools'
import { deepFreeze } from '../shared/resolve'
import { isInScope, isTenancyScope } from '../shared/scope'
import type { Tenancy, TenancyState } from '../shared/types'
import { getRouteScopes } from './scope'
import { useTenancyState } from './state'

type Listener = (snapshot: DevtoolsSnapshot) => void

/**
 * Publishes a read-only snapshot of the tenancy for the Tenancy tab of Nuxt
 * DevTools, in `nuxt dev` only. The tab's iframe is on the same origin and
 * reads it from its parent window, so opening the tab makes no request and
 * calls no resolver. The snapshot holds what the browser already has: the
 * public tenant, how the host resolved and the route's scope, worked out with
 * the functions of the route middleware.
 */
export default defineNuxtPlugin({
  name: 'nuxt-tenancy:devtools',
  setup(nuxtApp) {
    const state = useTenancyState()
    const error = useError()
    const router = useRouter()
    const listeners = new Set<Listener>()

    // Synchronous: `runWithContext` only widens its type to a promise.
    const take = () => nuxtApp.runWithContext(() => toSnapshot(state.value, router.currentRoute.value, error.value, router)) as DevtoolsSnapshot
    let snapshot = take()

    const host: DevtoolsHost = {
      version: DEVTOOLS_VERSION,
      snapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    }
    Object.defineProperty(window, DEVTOOLS_GLOBAL, { value: Object.freeze(host), configurable: true })
    // For a tab that loaded before this plugin ran.
    window.dispatchEvent(new Event(DEVTOOLS_EVENT))

    // The getter tracks what the snapshot reads and no more: a deep watch of
    // the route would walk the components of every matched record.
    watch(take, (value) => {
      snapshot = value
      for (const listener of listeners) {
        // A listener of a tab that was closed without unsubscribing belongs
        // to a page that is gone, and calling it can throw.
        try {
          listener(snapshot)
        }
        catch {
          listeners.delete(listener)
        }
      }
    }, { flush: 'post' })
  },
})

/** The part of a route that the snapshot reads, of the current route or of one the router resolved. */
type SnapshotRoute = Pick<RouteLocationNormalized, 'path' | 'meta' | 'matched'>

/**
 * The snapshot of the app as it is. A copy, frozen, so the tab cannot change
 * the app. `router` finds the route under a 404 error page.
 */
export function toSnapshot(state: TenancyState | null, route: SnapshotRoute | undefined, error: unknown, router?: Pick<Router, 'resolve'>): DevtoolsSnapshot {
  const tenancy = state?.tenancy ?? null
  const shown = error ? findErrorRoute(error, router) : route
  return deepFreeze({
    // The state is reactive, and tenant data is JSON on its way to the browser.
    state: state ? JSON.parse(JSON.stringify({ tenant: state.tenant, tenancy: state.tenancy })) as TenancyState : null,
    route: shown ? toRoute(shown, tenancy) : null,
    error: error ? { status: readStatus(error) } : null,
  })
}

/**
 * The route an error page hides, when the error says which. The router may
 * still be on the page before, so it is not asked for its current route. A
 * 404 of a route outside its scope, from the server or the app, and Nuxt's
 * own for a URL that no page matches both carry the path, without the base
 * URL or the prefix of a tenant in the path, and the router resolves it as it
 * would a navigation. Any other error hides its route.
 */
function findErrorRoute(error: unknown, router: Pick<Router, 'resolve'> | undefined): SnapshotRoute | undefined {
  const path = (error as { data?: { path?: unknown } | null }).data?.path
  if (!router || readStatus(error) !== 404 || typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//'))
    return
  try {
    return router.resolve(path)
  }
  catch {
    // A path the router cannot read.
  }
}

function toRoute(route: SnapshotRoute, tenancy: Tenancy | null): DevtoolsRoute {
  const scopes = getRouteScopes(route).map(({ source, scope }) => ({
    source,
    scope: toScopeText(scope),
    valid: isTenancyScope(scope),
    inScope: tenancy ? isInScope(scope, tenancy) : null,
  }))
  return {
    path: route.path,
    matched: route.matched.length > 0,
    scopes,
    inScope: tenancy ? scopes.every(scope => scope.inScope) : null,
  }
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

function readStatus(error: unknown): number {
  const { status, statusCode } = error as { status?: unknown, statusCode?: unknown }
  const value = status ?? statusCode
  return typeof value === 'number' ? value : 500
}
