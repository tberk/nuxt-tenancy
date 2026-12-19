import { createHash } from 'node:crypto'
import { createError } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import nitro from '#nuxt-tenancy/nitro'
// The development override in `nuxt dev`, or `null` in a production build.
import devOverride from '#nuxt-tenancy/override'
import { serializeCacheIdentity } from '../shared/cache'
import { getRequestHost, requestProtocol } from '../shared/host'
import type { Protocol } from '../shared/host'
import type { ResolvedTenancyOptions, Tenancy } from '../shared/types'
import { getHeaders } from './resolver'

// A cached handler outlives the request that created it. The rule only
// gets this stateless function, never the identity of one request.
const keys = new WeakMap<object, string>()
const publicVary = new WeakMap<object, string[]>()

function getKey(event: { context: object }): string {
  const key = keys.get(event.context)
  // Never fall back to a key without the owner.
  if (!key)
    throw createError({ status: 500, statusText: 'Tenant Resolution Failed' })
  return key
}

/** The request headers to add to `Vary` on this response, if it can be cached. */
export function getPublicVary(event: { context: object }): string[] | undefined {
  return publicVary.get(event.context)
}

export interface RouteCache {
  /** Key a path that skips tenancy by its request alone. */
  exclude: () => void
  /** Key an admitted request by its owner or state. */
  partition: (tenancy: Tenancy) => void
}

/**
 * Take over the key of the route cache rule for this request. Call it before
 * anything asynchronous: Nitro creates a cached handler from the options of
 * the first request that reaches it. A request that ends up with no key
 * fails instead of sharing a response.
 */
export function openRouteCache(event: RequestEvent, url: URL | null, options: ResolvedTenancyOptions): RouteCache | null {
  const cache = nitro.cacheRule(event)
  if (!cache)
    return null
  nitro.setCacheKey(event, cache, getKey)

  const method = nitro.requestMethod(event)
  let headers: Headers
  try {
    headers = getHeaders(event)
    // Nitro bypasses its route cache for these on both builders.
    if (!url || (method !== 'GET' && method !== 'HEAD') || headers.has('range'))
      return null
  }
  catch {
    // A malformed host. Admission denies it before the cache.
    return null
  }
  const varies = [...new Set((cache.varies ?? []).map(name => name.toLowerCase()))]
  const transport: Protocol = url.protocol === 'https:' ? 'https' : 'http'

  function select(state: string, tenancy?: Tenancy) {
    const identity = serializeCacheIdentity({
      state,
      tenantId: tenancy?.tenantId ?? null,
      scheme: requestProtocol(headers, options, transport),
      authority: getRequestHost(headers, options),
      host: tenancy?.host ?? null,
      simulated: import.meta.dev && !!tenancy?.overridden,
      method,
      pathname: url!.pathname,
      search: url!.search,
      headers: varies.map(name => [name, headers.get(name)]),
    })
    keys.set(event.context, createHash('sha256').update(identity).digest('hex'))
    nitro.stageVary?.(event)
  }

  return {
    exclude() {
      select('excluded')
      publicVary.set(event.context, varies)
    },
    partition(tenancy) {
      // Neither an application's ETag nor a timestamp proves ownership.
      // Without them Nitro cannot answer 304 from another owner's entry.
      for (const name of ['if-none-match', 'if-modified-since'])
        nitro.setRequestHeader(event, name, null)
      select(tenancy.state, tenancy)
      // A simulated host comes from the override cookie.
      publicVary.set(event.context, import.meta.dev && devOverride ? [...varies, 'cookie'] : varies)
    },
  }
}
