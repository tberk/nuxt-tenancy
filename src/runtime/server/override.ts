import { getCookie } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import dispatcher from '#nuxt-tenancy/dispatch'
import { deserializeOverride, OVERRIDE_COOKIE, OVERRIDE_ENDPOINT, OVERRIDE_HEADER, serializeOverride } from '../shared/override'
import type { TenancyOverride } from '../shared/override'

/**
 * The development override as the server middleware uses it. The module
 * builds this file into the server in `nuxt dev` only, so a production build
 * holds none of it.
 */
export interface DevOverride {
  /** Whether a path below the app's base URL is the override endpoint. */
  isEndpoint: (path: string) => boolean
  /**
   * The override of a request, from its cookie, or `null` without one. Sets
   * the internal header that cached routes vary by, or removes one a client
   * sent, so a cache entry is never shared between overridden values.
   */
  read: (event: RequestEvent) => TenancyOverride | null
}

const devOverride: DevOverride = {
  isEndpoint: path => path === OVERRIDE_ENDPOINT,
  read(event) {
    let override: TenancyOverride | null = null
    try {
      override = deserializeOverride(getCookie(event, OVERRIDE_COOKIE))
    }
    catch {
      // A malformed cookie header carries no override.
    }
    dispatcher.setRequestHeader(event, OVERRIDE_HEADER, override ? serializeOverride(override) : null)
    return override
  },
}

export default devOverride
