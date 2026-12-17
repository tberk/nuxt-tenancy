import { getRequestHeader, getRequestProtocol, serverFetch } from 'nuxt/server'
import dispatcher from '#nuxt-tenancy/dispatch'
import { normalizeHost } from '../shared/host'
import { withoutTenant } from './tenant-context'
import { getResolutionHeaders } from '../shared/resolve'
import type { Tenancy } from '../shared/types'
import { getOptions } from './options'
import type { TenancyEvent } from './context'

// `serverFetch` for one path and method, to take its typed path, options and
// response without its event: it accepts only the `nuxt/server` event, which
// the h3 event of an auto-imported `defineEventHandler` on Nitro v2 is not.
// Nuxt keeps it strict by design (https://github.com/nuxt/nuxt/issues/37494),
// so `tenantFetch` takes the wider `TenancyEvent` and the `ServerFetchEvent`
// casts below stay.
type ServerFetch<P extends string, M extends string> = typeof serverFetch<P, M>
type ServerFetchParameters<P extends string, M extends string> = Parameters<ServerFetch<P, M>>
type ServerFetchEvent = Parameters<typeof serverFetch>[0]

// A scheme such as `https:`, or a protocol-relative `//host`.
const ABSOLUTE_URL_RE = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i

/**
 * Fetch a route of this app in-process with the request's host and tenant headers.
 *
 * Works like `serverFetch(event, path, init)` from `nuxt/server`, and also
 * passes on the request headers the tenant was resolved from: `Host`, and
 * `X-Forwarded-Host` and the tenant header when the options read them. The
 * called route resolves its own tenant. If the host changes hands between
 * requests, the two routes can resolve different tenants. With
 * `trustForwardedProto`, it also sends the scheme in `X-Forwarded-Proto`.
 * `serverFetch` alone forwards only `cookie` and `authorization`, so the
 * route sees no tenant.
 * For a tenant found in the path, the path is called below the tenant's
 * prefix: `/api/projects` as `/acme/api/projects`.
 *
 * Only paths of this app are accepted: an absolute URL throws, so tenant
 * headers never reach another server.
 *
 * @example
 * ```ts
 * // server/api/dashboard.ts
 * export default defineEventHandler(async (event) => {
 *   const res = await tenantFetch(event, '/api/projects')
 *   return { projects: await res.json() }
 * })
 * ```
 */
export function tenantFetch<P extends string, M extends string = 'get'>(event: TenancyEvent, path: ServerFetchParameters<P, M>[1], init: ServerFetchParameters<P, M>[2] = {}): ReturnType<ServerFetch<P, M>> {
  if (typeof path !== 'string' || ABSOLUTE_URL_RE.test(path))
    throw new TypeError(`[nuxt-tenancy] tenantFetch() only calls routes of this app. Got "${String(path)}", use $fetch for other servers.`)

  // Keep the caller's resolution headers even if `init` supplies other values.
  // A header missing from the request stays missing.
  const headers = new Headers(init.headers)
  const options = getOptions()
  for (const name of getResolutionHeaders(options)) {
    const value = getRequestHeader(event as ServerFetchEvent, name)
    if (value)
      headers.set(name, value)
    else
      headers.delete(name)
  }

  if (options.trustForwardedProto)
    headers.set('x-forwarded-proto', getRequestProtocol(event as ServerFetchEvent, { xForwardedProto: true }))

  // A tenant in the path is found by its prefix, which the app's paths lack.
  const tenancy = event.context.tenancy as Tenancy | undefined
  const prefix = tenancy?.state === 'tenant' ? tenancy.pathPrefix : undefined
  const target = (prefix ? `${prefix}${path.startsWith('/') ? '' : '/'}${path}` : path) as typeof path

  return serverFetch<P, M>(event as ServerFetchEvent, target, { ...init, headers })
}

/** Read a route on an explicit host, without a visitor or task context. */
export function tenantFetchAs(host: string, path: string, options: { protocol?: 'http' | 'https', accept?: string } = {}): Promise<Response> {
  if (!normalizeHost(host))
    throw new TypeError('[nuxt-tenancy] tenantFetchAs() needs a valid host, optionally with a port.')
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\\\r\n\t]/.test(path))
    throw new TypeError('[nuxt-tenancy] tenantFetchAs() needs a path starting with a single slash.')
  const headers = new Headers({ host })
  if (options.accept)
    headers.set('accept', options.accept)
  if (options.protocol) {
    if (options.protocol !== 'http' && options.protocol !== 'https')
      throw new TypeError('[nuxt-tenancy] tenantFetchAs() accepts only http or https.')
    if (options.protocol === 'https' && !getOptions().trustForwardedProto)
      throw new TypeError('[nuxt-tenancy] tenantFetchAs() needs trustForwardedProto to render as https.')
    headers.set('x-forwarded-proto', options.protocol)
  }
  const base = (dispatcher.getAppConfig().baseURL ?? '/').replace(/\/+$/, '')
  return withoutTenant(() => dispatcher.fetch(base + path, { headers }))
}
