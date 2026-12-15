import type { TenancyState } from './types'

/**
 * The path of the Tenancy tab of Nuxt DevTools, below `app.baseURL`. The
 * Vite dev server answers it before any server middleware, so on every host
 * it is never scoped, never prefixed and never an Unknown Host 404, and the
 * tab loads on the host of the page DevTools is open on.
 */
export const DEVTOOLS_PATH = '/__tenancy/devtools'

/**
 * The global of the app's window that holds the {@link DevtoolsHost}. The
 * tab's iframe is on the same origin and reads it from its parent window.
 */
export const DEVTOOLS_GLOBAL = '__NUXT_TENANCY_DEVTOOLS__'

/**
 * The event the app's window gets once it holds the {@link DevtoolsHost}, for
 * a tab that loaded before the app's plugins ran.
 */
export const DEVTOOLS_EVENT = 'nuxt-tenancy:devtools'

/** The version of the {@link DevtoolsHost} contract, raised on a breaking change. */
export const DEVTOOLS_VERSION = 1

/** Where a route's scope comes from. The route groups of 0.7 add a third. */
export type DevtoolsScopeSourceName = 'rule' | 'page'

/** One source of a route's scope. */
export interface DevtoolsScopeSource {
  /** `'rule'` for the `tenancy` route rules of the path, `'page'` for `definePageMeta({ tenancy })`. */
  source: DevtoolsScopeSourceName
  /** The scope as text. A value that is not a scope is kept, so the tab can show it. */
  scope: string
  /** Whether the value is one of `'tenant'`, `'apex'` and `'any'`. */
  valid: boolean
  /** Whether the current host is inside this scope, or `null` while the host is not resolved. */
  inScope: boolean | null
}

/** The current route, as the scope check sees it. */
export interface DevtoolsRoute {
  /** The path, without the query string, the fragment or a path tenant's prefix. */
  path: string
  /** The sources that set a scope, in the order they are checked. */
  scopes: DevtoolsScopeSource[]
  /** Whether the host is inside every scope, or `null` while the host is not resolved. */
  inScope: boolean | null
}

/**
 * A read-only picture of the app's tenancy, for the DevTools tab. It holds
 * what the app already has in the browser: the public tenant, how the host
 * resolved, and the route's scope. Nothing in it is fetched for the tab.
 */
export interface DevtoolsSnapshot {
  /** The tenancy state, or `null` while the tenant is not known yet. */
  state: TenancyState | null
  /** The current route, or `null` while an error page hides it. */
  route: DevtoolsRoute | null
  /** The status of the error page on screen, which hides the route, or `null` when there is none. */
  error: { status: number } | null
}

/** What the app's window holds under {@link DEVTOOLS_GLOBAL}. */
export interface DevtoolsHost {
  version: typeof DEVTOOLS_VERSION
  /** The current snapshot. Frozen, so the tab cannot change the app's state. */
  snapshot: () => DevtoolsSnapshot
  /** Calls `listener` with each new snapshot. Returns a function that stops it. */
  subscribe: (listener: (snapshot: DevtoolsSnapshot) => void) => () => void
}
