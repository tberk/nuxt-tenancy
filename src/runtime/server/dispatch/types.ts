import type { RequestEvent } from 'nuxt/server'
import type { Tenancy, Tenant } from '../../shared/types'

/** A tenant that the `path` resolver found, with the prefix it is served under. */
export interface PathTenancy {
  tenancy: Extract<Tenancy, { state: 'tenant' }> & { pathPrefix: string }
  tenant: Readonly<Tenant>
}

/**
 * How a request of a tenant in the path is handed to the app without the
 * tenant's prefix. Nitro v2 and v3 route requests differently, so each has
 * its own implementation, picked at build time.
 */
export interface PathDispatcher {
  /** The pathname below the app base, which h3 v1 already removed. */
  appPath: (pathname: string) => string
  /** A fresh in-process request outside any path tenant's dispatch. */
  fetch: (path: string, init: RequestInit) => Promise<Response>
  /**
   * The tenant that this request carries from inside the server: it was
   * dispatched without its prefix, or fetched in-process while rendering a
   * page of the tenant. A request from the network never carries one.
   */
  getCarried: (event: RequestEvent) => PathTenancy | null
  /**
   * Handle the request again as `pathname`, the path below the app's base URL
   * without the tenant's prefix, and add the prefix to a redirect it answers.
   * Returns the response, or nothing when it was sent already.
   */
  dispatch: (event: RequestEvent, pathname: string, found: PathTenancy) => Promise<Response | undefined>
  /** The app's own config, with the base URL that the tenants' prefixes are below. */
  getAppConfig: () => { baseURL?: string, cdnURL?: string }
  /**
   * Make the tenant's prefix the app's base URL for a request that is known
   * to be the tenant's, so the page renders its links, redirects and config
   * below the prefix.
   */
  setBaseURL: (event: RequestEvent, found: PathTenancy) => void
  /** Set a header of the incoming request, or remove it with `null`. */
  setRequestHeader: (event: RequestEvent, name: string, value: string | null) => void
}

/** Read a carried tenant from a context object of the server's own making. */
export function readCarried(context: unknown): PathTenancy | null {
  const { tenancy, tenant } = (context ?? {}) as { tenancy?: Tenancy, tenant?: Readonly<Tenant> | null }
  if (tenant && tenancy?.state === 'tenant' && tenancy.resolver === 'path' && tenancy.pathPrefix)
    return { tenancy: tenancy as PathTenancy['tenancy'], tenant }
  return null
}
