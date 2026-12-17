import { defineEventHandler } from 'nuxt/server'
import recorder from '#nuxt-tenancy/recorder'
import { DEVTOOLS_VERSION } from '../../shared/devtools'
import type { DevtoolsRequestsResponse } from '../../shared/devtools'
import { getOptions } from '../options'
import { getTenantLookupCacheStats } from '../resolver'

/**
 * The endpoint of the Requests view of the Tenancy tab of Nuxt DevTools,
 * registered in `nuxt dev` with DevTools v4 only: the dev server's recent
 * resolutions on every host, the numbers of the lookup resolver's cache, and
 * the part of the options that decides how a host resolves.
 *
 * The server middleware does not resolve requests to this path, so asking
 * calls no resolver and is answered on a host that has no tenant. The answer
 * holds hosts, paths and tenant ids, and no header, cookie, query string or
 * tenant data.
 */
export default defineEventHandler((event): DevtoolsRequestsResponse => {
  event.res.headers.set('cache-control', 'no-store')
  const { resolvers, rootDomains, unknownHost } = getOptions()
  let cache: DevtoolsRequestsResponse['cache'] = null
  try {
    cache = getTenantLookupCacheStats()
  }
  catch {
    // A resolver file that exports no resolver fails every request with its
    // own error, and has no cache.
  }
  return {
    version: DEVTOOLS_VERSION,
    ...recorder!.list(),
    cache,
    options: { resolvers, rootDomains, unknownHost },
  }
})
