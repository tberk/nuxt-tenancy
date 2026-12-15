import type { Tenancy, TenancyState, TenantResolverName, UnknownHostMode } from './types'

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

/**
 * The sources of a route's scope, in the order they are checked. The route
 * groups of 0.7 add a third.
 */
export const DEVTOOLS_SCOPE_SOURCES = ['rule', 'page'] as const

/** Where a route's scope comes from. */
export type DevtoolsScopeSourceName = typeof DEVTOOLS_SCOPE_SOURCES[number]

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

/**
 * The route of the page, as the scope check sees it: the current route, or
 * under a 404 error page the route that the path of the error matches.
 */
export interface DevtoolsRoute {
  /** The path, without the query string, the fragment or a path tenant's prefix. */
  path: string
  /** Whether a page matches the path. Route rules can scope a path that no page matches. */
  matched: boolean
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
  /**
   * The current route. Under an error page it is the route that the path of
   * a 404 matches, which the router is asked for, or `null` for any other
   * error: the router may still be on the page before.
   */
  route: DevtoolsRoute | null
  /** The status of the error page on screen, or `null` when there is none. */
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

/**
 * The endpoint the Requests view of the tab reads, below `app.baseURL`. It
 * exists in `nuxt dev` with DevTools v4 only. The server middleware does not
 * resolve requests to it, so it is answered on every host, also on one that
 * has no tenant, is never scoped and is not recorded itself.
 */
export const DEVTOOLS_REQUESTS_ENDPOINT = '/__tenancy/requests'

/** How many requests the dev server keeps. The oldest is dropped first. */
export const DEVTOOLS_REQUESTS_LIMIT = 100

/**
 * Where the server leaves a function on the context of a request it records,
 * for the app to report the scopes it checked while it rendered the page.
 */
export const DEVTOOLS_REPORT_KEY = '_tenancyDevtoolsReport'

/** Reports the scopes of the route the app rendered for a request. */
export type DevtoolsScopeReport = (scopes: DevtoolsScopeSource[]) => void

/** Where the answer of a lookup came from. As `TenantLookupSource` of the server. */
export type DevtoolsLookupSource = 'memory' | 'shared' | 'store' | 'resolver'

/** One resolver that a request was resolved with, in the order of `resolvers`. */
export interface DevtoolsResolverStep {
  resolver: TenantResolverName
  /**
   * `'tenant'` when it found one, which ends the resolution, `'none'` when it
   * found none, `'skipped'` when it was not asked, as the lookup resolver is
   * not about `www`, and `'failed'` when it threw.
   */
  result: 'tenant' | 'none' | 'skipped' | 'failed'
  /** The tenant it found. */
  tenantId?: string
  /** The call of the lookup resolver, by `lookup` and by `path` without a `tenants` list. */
  lookup?: {
    source: DevtoolsLookupSource
    /** How long the request waited for the answer, in milliseconds. */
    duration: number
  }
}

/**
 * What the module did with a request: let it through, answered the 404 of an
 * unknown host or of a route outside its scope, redirected it to the tenant's
 * primary host, or failed to resolve it.
 */
export type DevtoolsOutcome = 'served' | 'unknown-host' | 'out-of-scope' | 'redirect' | 'error'

/**
 * One request as the dev server resolved it. It holds no header, cookie or
 * query string of the request, and no tenant data.
 */
export interface DevtoolsRequest {
  /** Counts up from 1 for the life of the server. */
  id: number
  /** When it arrived, in milliseconds since the epoch. */
  time: number
  method: string
  /** The path as it was requested, with the prefix of a tenant in the path and without the query string. */
  path: string
  /** How the host resolved, or `null` when the resolution failed. */
  tenancy: Tenancy | null
  /** The host the request was made to, normalised, or `null` for a malformed one. Under the development override, `tenancy.host` is the host it resolved as. */
  host: string | null
  /** The resolvers that were asked, in order. Empty for a request that came from inside the server with its tenant. */
  steps: DevtoolsResolverStep[]
  /** Whether the request came from inside the server with the tenant of the request that made it. */
  carried: boolean
  /** How long the resolution took, in milliseconds. */
  duration: number
  /** The scopes of the route: of its route rules, and of the page when the app rendered one. */
  scopes: DevtoolsScopeSource[]
  outcome: DevtoolsOutcome
}

/** What the endpoint of the Requests view answers. */
export interface DevtoolsRequestsResponse {
  /** Identifies the recorder that assigned the request IDs, which start over on restart. */
  recorderId: string
  version: typeof DEVTOOLS_VERSION
  /** The requests the server kept, newest first. */
  requests: DevtoolsRequest[]
  /** How many requests were recorded since the server started. */
  total: number
  /** How many requests the server keeps. */
  limit: number
  /** The numbers of the lookup resolver's cache, or `null` without a lookup resolver. */
  cache: DevtoolsCacheStats | null
  /** The part of the module options that decides how a host resolves. */
  options: {
    resolvers: TenantResolverName[]
    rootDomains: string[]
    unknownHost: UnknownHostMode
  }
}

/** The numbers of the lookup resolver's cache. As `TenantCacheStats` of the server. */
export interface DevtoolsCacheStats {
  entries: { hosts: number, unknownHosts: number, paths: number, unknownPaths: number }
  maxEntries: number
  maxAge: number
  unknownMaxAge: number
  lookups: Record<DevtoolsLookupSource | 'failed', number>
}

/**
 * The endpoint the Tenants view of the tab reads, below `app.baseURL`. It
 * exists in `nuxt dev` with DevTools v4 only, and like the endpoint of the
 * Requests view it is answered on every host, is never scoped and is not
 * recorded itself.
 */
export const DEVTOOLS_TENANTS_ENDPOINT = '/__tenancy/tenants'

/** A tenant the dev server resolved that the module options do not list. */
export interface DevtoolsSeenTenant {
  tenantId: string
  /** The resolver that found it. */
  resolver: TenantResolverName
  /** The host it resolved on, which is the overridden host under the development override. */
  host: string
  /** The prefix of a tenant in the path, such as `/hooli`, or `null`. */
  pathPrefix: string | null
}

/**
 * What the endpoint of the Tenants view answers: the tenants the module
 * options name, those the dev server resolved without them, and the
 * development override of the host it was asked on. It holds tenant ids and
 * hosts, and no tenant data.
 */
export interface DevtoolsTenantsResponse {
  version: typeof DEVTOOLS_VERSION
  /** The app's base URL, with a trailing slash. */
  baseURL: string
  /** The host the endpoint was asked on, normalised, or `null` for a malformed one. */
  host: string | null
  /** The part of the module options that decides which hosts a tenant opens on. */
  options: {
    resolvers: TenantResolverName[]
    rootDomains: string[]
    apexSubdomains: string[]
    reservedSubdomains: string[]
    tenantHeader: string
  }
  /** The ids of `tenants`, in order, or `null` when the option is not set. */
  tenants: string[] | null
  /** The entries of `customDomains`, in order. */
  customDomains: { host: string, tenantId: string }[]
  /**
   * Tenants that are not in `tenants` or `customDomains`, newest first, as
   * the dev server resolved them in the requests it keeps for the Requests
   * view: tenants of the lookup resolver, for one. No resolver is asked.
   */
  seen: DevtoolsSeenTenant[]
  /** The development override of this browser on this host. */
  override: {
    /** Whether the override is on, which `devOverride: false` turns off. */
    enabled: boolean
    /** The override, or `null` without one. */
    current: { host?: string, header?: string } | null
  }
}
