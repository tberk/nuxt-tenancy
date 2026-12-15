import { watch } from 'vue'
import { defineNuxtPlugin, useError, useRouter } from '#app'
import type { RouteLocationNormalized } from 'vue-router'
import { DEVTOOLS_GLOBAL, DEVTOOLS_VERSION } from '../shared/devtools'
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
    const take = () => nuxtApp.runWithContext(() => toSnapshot(state.value, router.currentRoute.value, error.value)) as DevtoolsSnapshot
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

    watch([state, () => router.currentRoute.value, error], () => {
      snapshot = take()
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
    }, { deep: true, flush: 'post' })
  },
})

/** The snapshot of the app as it is. A copy, frozen, so the tab cannot change the app. */
export function toSnapshot(state: TenancyState | null, route: RouteLocationNormalized | undefined, error: unknown): DevtoolsSnapshot {
  const tenancy = state?.tenancy ?? null
  return deepFreeze({
    // The state is reactive, and tenant data is JSON on its way to the browser.
    state: state ? JSON.parse(JSON.stringify({ tenant: state.tenant, tenancy: state.tenancy })) as TenancyState : null,
    // An error page hides the route: the router may still be on the one before.
    route: route && !error ? toRoute(route, tenancy) : null,
    error: error ? { status: readStatus(error) } : null,
  })
}

function toRoute(route: RouteLocationNormalized, tenancy: Tenancy | null): DevtoolsRoute {
  const scopes = getRouteScopes(route).map(({ source, scope }) => ({
    source,
    scope: typeof scope === 'string' ? scope : JSON.stringify(scope) ?? String(scope),
    valid: isTenancyScope(scope),
    inScope: tenancy ? isInScope(scope, tenancy) : null,
  }))
  return {
    path: route.path,
    scopes,
    inScope: tenancy ? scopes.every(scope => scope.inScope) : null,
  }
}

function readStatus(error: unknown): number {
  const { status, statusCode } = error as { status?: unknown, statusCode?: unknown }
  const value = status ?? statusCode
  return typeof value === 'number' ? value : 500
}
