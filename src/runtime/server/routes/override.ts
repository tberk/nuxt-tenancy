import { createError, defineEventHandler, deleteCookie, getQuery, sendRedirect, setCookie, useRuntimeConfig } from 'nuxt/server'
import devOverride from '#nuxt-tenancy/override'
import { normalizeHost } from '../../shared/host'
import { getReturnPath, OVERRIDE_COOKIE, overrideBase, parseOverride, serializeOverride } from '../../shared/override'
import type { TenancyOverride } from '../../shared/override'
import { getOptions } from '../options'
import { readRequestHost } from '../resolver'

/** What the override endpoint answers without a query. */
export interface OverrideResponse {
  /** The override of this browser on this host, or `null` without one. */
  override: TenancyOverride | null
  /** The host the request was made to, which the override stands in for. */
  host: string | null
}

/**
 * The development override's endpoint, registered in `nuxt dev` only:
 *
 * - `?host=acme.io` sets the override and redirects to `to`, a path
 *   under the app base, or to the base URL itself.
 * - `?clear` removes the override and redirects the same way.
 * - Without a query, answers the current override as JSON.
 *
 * The server middleware does not resolve requests to this path, so the
 * override can be cleared on a host that has no tenant.
 */
export default defineEventHandler((event) => {
  event.res.headers.set('cache-control', 'no-store')
  const query = getQuery(event) as Record<string, unknown>

  if (query.clear === undefined && query.host === undefined && query.header === undefined) {
    const response: OverrideResponse = { override: devOverride!.read(event), host: normalizeHost(readRequestHost(event, getOptions())) }
    return response
  }

  const configured = useRuntimeConfig().app.baseURL || '/'
  const base = overrideBase(configured)
  const to = query.to === undefined ? base : getReturnPath(query.to, base)
  if (!to)
    throw invalid(`"to" must be a path under the app base "${base}".`)

  if (query.clear !== undefined) {
    // Earlier versions used the configured path verbatim. Clear both so
    // an old session cookie cannot restore the simulation.
    if (configured !== base)
      deleteCookie(event, OVERRIDE_COOKIE, { path: configured })
    deleteCookie(event, OVERRIDE_COOKIE, { path: base })
    return sendRedirect(event, to, 302)
  }

  const override = parseOverride({ host: query.host, header: query.header })
  if (typeof override === 'string')
    throw invalid(override)

  // Host-only and without `Max-Age`: it holds on this host until the browser
  // session ends or the override is cleared.
  setCookie(event, OVERRIDE_COOKIE, serializeOverride(override), { path: base, httpOnly: true, sameSite: 'lax' })
  return sendRedirect(event, to, 302)
})

function invalid(message: string): Error {
  return createError({ status: 400, statusText: 'Invalid Override', message })
}
