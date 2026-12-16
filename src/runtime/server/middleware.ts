import { createError, defineEventHandler, matchRouteRules, sendRedirect } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
// How a request is handled again without a tenant's path prefix, per Nitro version.
import dispatcher from '#nuxt-tenancy/dispatch'
// The development override in `nuxt dev`, or `null` in a production build.
import devOverride from '#nuxt-tenancy/override'
// The recording of the Requests view of the DevTools tab in `nuxt dev`, or
// `null` in any other build.
import recorder from '#nuxt-tenancy/recorder'
import { normalizeHost } from '../shared/host'
import { isIgnoredPath, TENANCY_ENDPOINT } from '../shared/paths'
import { getPathSegment, PATH_TENANT_HEADER, stripPathPrefix } from '../shared/resolve'
import { getScopePath, isInScope, OUT_OF_SCOPE_KEY, stripBase } from '../shared/scope'
import type { ResolvedTenancyOptions, Tenancy, Tenant } from '../shared/types'
import { applyApexSiteConfig, applyTenantSiteConfig } from './site-config'
import type { PathTenancy } from './dispatch/types'
import { getOptions } from './options'
import { callTenancyHook, readRequestHost, resolveHost, resolveRequest, toResolutionError } from './resolver'
import type { RequestRecording } from './recorder'
import type { Resolved } from './resolver'

function getURL(event: { url?: URL, req: Request }): URL | null {
  // Reading `event.url` parses the request URL, which throws when the `Host`
  // header is malformed, such as a port out of range or a list of hosts.
  try {
    return event.url ?? new URL(event.req.url)
  }
  catch {
    return null
  }
}

// Nuxt renders its error page through an internal request to this path, with
// the original headers. Throwing there again would turn a 404 into a 500.
const NUXT_ERROR_PATH = '/__nuxt_error'

/**
 * The first path segment that the `path` resolver checks. The error page of a
 * tenant in the path is rendered through a request to the error path, which
 * has the headers of the failed request and so the header this server set on
 * it. The value is checked like a segment of the path, so a client that sends
 * the header gets nothing that the tenant's own path would not give.
 */
function readPathSegment(pathname: string, header: string | null): string | null {
  if (pathname !== NUXT_ERROR_PATH)
    return getPathSegment(pathname)
  return header ? getPathSegment(`/${header}`) : null
}

/** A request header, or `null` when the request is too malformed to read. */
function readHeader(event: RequestEvent, name: string): string | null {
  try {
    return event.req.headers.get(name)
  }
  catch {
    return null
  }
}

/**
 * Mark a request for a 404 when the `tenancy` route rule of its path does not
 * serve it: a tenant asking for an apex route, or the reverse. The rule is
 * matched by the path below the app's base URL, and without the prefix of a
 * tenant in the path, as route rules are written. The payload of a page has
 * the scope of the page.
 *
 * The 404 itself is answered by the handler in `scope.ts`, which runs after
 * all other server middleware, as a URL that no page and no server route
 * matches passes all of it before Nuxt answers the 404. What other middleware
 * adds to the response, such as the headers of a module, is then on both, and
 * the 404 has the same wording, so a route outside its scope is answered like
 * one that does not exist.
 *
 * The error page and the tenancy endpoint are never scoped: the first renders
 * the 404 that this check answers, and the app asks the second on every host.
 *
 * Returns whether the request is outside the scope.
 */
function checkScope(event: RequestEvent, tenancy: Tenancy, url: URL | null, recording?: RequestRecording | null): boolean {
  const path = stripBase(url?.pathname ?? '', dispatcher.getAppConfig().baseURL)
  if (path === NUXT_ERROR_PATH || path === TENANCY_ENDPOINT)
    return false
  const { tenancy: scope } = matchRouteRules(getScopePath(path), event.req.method) as { tenancy?: unknown }
  recording?.rule(scope, tenancy)
  if (isInScope(scope, tenancy))
    return false
  ;(event.context as Record<string, unknown>)[OUT_OF_SCOPE_KEY] = path
  return true
}

/**
 * Where a tenant's `GET` or `HEAD` request goes on its primary host, from its
 * `site.url`, or `null` when nowhere: the request has another method, the
 * tenant has no `site.url` or is on that host already, or that host does not
 * resolve to the same tenant. Only page requests are redirected there.
 */
async function getPrimaryHostRedirect(event: RequestEvent, options: ResolvedTenancyOptions, result: Resolved, url: URL | null): Promise<string | null> {
  const { tenancy, tenant } = result
  if (!url || !tenant || tenancy.state !== 'tenant' || tenancy.resolver === 'header' || tenancy.resolver === 'path')
    return null
  const method = event.req.method
  if (method !== 'GET' && method !== 'HEAD')
    return null
  let primary: URL
  try {
    primary = new URL(String(tenant.site?.url ?? ''))
  }
  catch {
    return null
  }
  const host = normalizeHost(primary.host)
  if ((primary.protocol !== 'https:' && primary.protocol !== 'http:') || !host || host === tenancy.host)
    return null
  // A primary host that is not the tenant's would send visitors to another
  // tenant or to a 404, so the redirect is only made when it resolves back,
  // by its host alone: not by a header of this request.
  const target = await resolveHost(event, { ...options, resolvers: options.resolvers.filter(name => name !== 'header' && name !== 'path') }, primary.host, null)
  if (target.tenancy.state !== 'tenant' || target.tenancy.tenantId !== tenancy.tenantId)
    return null
  return `${primary.origin}${url.pathname}${url.search}`
}

export default defineEventHandler(async (event) => {
  // Prerendered pages are served to every host, so they are rendered with no
  // tenant. The app resolves the tenant in the browser after hydration.
  if (import.meta.prerender)
    return

  const options = getOptions()
  // Keep the scheme in Nitro's cache key and on the request it renders.
  // Only HTTP and HTTPS are valid, including on an in-process request.
  if (options.trustForwardedProto) {
    const proto = readHeader(event, 'x-forwarded-proto')
    if (proto !== 'http' && proto !== 'https')
      dispatcher.setRequestHeader(event, 'x-forwarded-proto', getURL(event)?.protocol === 'https:' ? 'https' : 'http')
  }
  const usesPath = options.resolvers.includes('path')
  // Read on every request, as it also sets or removes the header that cached
  // routes vary by.
  const override = devOverride?.read(event) ?? null

  // A request of a tenant in the path that comes from inside the server: it
  // was dispatched below without the prefix, or the tenant's page fetched it
  // while rendering. It has no prefix to find the tenant by.
  const carried = usesPath ? dispatcher.getCarried(event) : null
  if (carried) {
    event.context.tenancy = carried.tenancy
    event.context.tenant = carried.tenant
    dispatcher.setRequestHeader(event, PATH_TENANT_HEADER, carried.tenancy.pathPrefix.slice(1))
    dispatcher.setBaseURL(event, carried)
    // The path has no prefix here, so it is the one route rules are matched
    // by. Checked once the header and the base URL are set, which the error
    // page of the 404 finds the tenant by.
    const carriedURL = getURL(event)
    const recording = recordCarried(event, options, carried.tenancy, carriedURL)
    const outOfScope = checkScope(event, carried.tenancy, carriedURL, recording)
    recording?.attach(event.context)
    if (options.siteConfig)
      applyTenantSiteConfig(event, carried.tenant, carried.tenancy, readRequestHost(event, options))
    // The hook is for requests that are served.
    if (!outOfScope)
      await runHook(event, carried.tenancy, carried.tenant, false)
    return
  }

  const url = getURL(event)
  // A request URL that does not parse is not one of the ignored paths.
  const pathname = url?.pathname ?? ''
  const tenantPath = usesPath ? dispatcher.appPath(pathname) : pathname

  // Route caches vary by the header, so a value from a client must not stay.
  let segment: string | null = null
  if (usesPath) {
    segment = readPathSegment(tenantPath, readHeader(event, PATH_TENANT_HEADER))
    dispatcher.setRequestHeader(event, PATH_TENANT_HEADER, null)
  }

  if (isIgnoredPath(pathname, options.ignorePaths))
    return

  const isErrorPage = pathname === NUXT_ERROR_PATH

  // The development override's endpoint answers on every host, also on one
  // that has no tenant, so an override that leads nowhere can be cleared.
  const basePath = stripBase(pathname, dispatcher.getAppConfig().baseURL)
  if (devOverride?.isEndpoint(basePath) || recorder?.isEndpoint(basePath))
    return

  // The error page is a second request for a visit that is recorded already.
  const recording = recorder && !isErrorPage
    ? recorder.start({ method: event.req.method, path: basePath, host: normalizeHost(readRequestHost(event, options)) })
    : null

  let result: Resolved
  try {
    result = await resolveRequest(event, options, segment, override, recording)
  }
  catch (error) {
    recording?.failed()
    // The error page of a failed resolution renders without a tenant.
    if (isErrorPage)
      return
    throw toResolutionError(error)
  }
  recording?.resolved(result.tenancy)

  // An overridden request stays on the host the browser is on: the primary
  // host is rarely one that resolves on this machine.
  if (options.redirectToPrimaryHost && !isErrorPage && !result.tenancy.overridden) {
    let location: string | null
    try {
      location = await getPrimaryHostRedirect(event, options, result, url)
    }
    catch (error) {
      recording?.outcome('error')
      throw toResolutionError(error)
    }
    if (location) {
      // The redirect comes before the scope of a route rule: the primary
      // host then answers a path outside its scope and a path that does not
      // exist alike, where a 404 for the first here would tell them apart.
      // Only page requests, which accept HTML, are redirected, so on this
      // host the answer depends on Accept, the redirect and every other
      // answer alike: a cache must not serve one in place of the other.
      event.res.headers.append('vary', 'accept')
      if (event.req.headers.get('accept')?.includes('text/html')) {
        recording?.outcome('redirect')
        return sendRedirect(event, location, options.redirectToPrimaryHost)
      }
    }
  }

  // A request of a tenant in the path is checked once it is dispatched
  // without the prefix. An unknown host that gets a 404 either way keeps the
  // one below, after its hook.
  const dispatched = result.tenancy.state === 'tenant' && !!result.tenancy.pathPrefix && !isErrorPage
  const rejected = result.tenancy.state === 'unknown' && options.unknownHost === '404'
  const outOfScope = !dispatched && !rejected && checkScope(event, result.tenancy, url, recording)
  if (rejected)
    recording?.outcome('unknown-host')

  event.context.tenancy = result.tenancy
  event.context.tenant = result.tenant
  if (!dispatched)
    recording?.attach(event.context)

  if (result.tenant && result.tenancy.state === 'tenant' && result.tenancy.pathPrefix) {
    const found = { tenancy: result.tenancy as PathTenancy['tenancy'], tenant: result.tenant }
    // The error page is requested by its own path, with no prefix to remove.
    // The dispatched request runs the hook, as it carries the tenant.
    if (!isErrorPage)
      return dispatcher.dispatch(event, stripPathPrefix(tenantPath, result.tenancy.pathPrefix), found)
    dispatcher.setRequestHeader(event, PATH_TENANT_HEADER, result.tenancy.pathPrefix.slice(1))
    dispatcher.setBaseURL(event, found)
  }

  if (options.siteConfig) {
    if (result.tenant && result.tenancy.state === 'tenant')
      applyTenantSiteConfig(event, result.tenant, result.tenancy, result.rawHost)
    else if (result.tenancy.state === 'apex')
      applyApexSiteConfig(event, result.tenancy, result.rawHost)
  }

  // The request goes on with its tenant, as one for a path that does not
  // exist does, and gets its 404 after all other middleware. The hook is for
  // requests that are served.
  if (outOfScope)
    return

  await runHook(event, result.tenancy, result.tenant, isErrorPage)

  if (result.tenancy.state === 'unknown' && options.unknownHost === '404' && !isErrorPage)
    throw createError({ status: 404, statusText: 'Unknown Host' })
})

/**
 * The recording of a request that came from inside the server with its
 * tenant, in `nuxt dev` with DevTools: the recording of the request it was
 * dispatched from, or a new one for a request the server fetched from itself.
 * The error page is a second request for a visit that is recorded already.
 */
function recordCarried(event: RequestEvent, options: ResolvedTenancyOptions, tenancy: Tenancy, url: URL | null): RequestRecording | null {
  if (!recorder)
    return null
  const path = stripBase(url?.pathname ?? '', dispatcher.getAppConfig().baseURL)
  if (path === NUXT_ERROR_PATH)
    return null
  return recorder.carried(tenancy, { method: event.req.method, path, host: normalizeHost(readRequestHost(event, options)) })
}

/**
 * Call the `tenancy:resolved` or `tenancy:unknown` server hook. On the error
 * page a failing hook is logged instead, so the error page still renders.
 */
async function runHook(event: RequestEvent, tenancy: Tenancy, tenant: Readonly<Tenant> | null, isErrorPage: boolean): Promise<void> {
  // The error page of an unknown host is a second request for the same
  // visit, which the hook was called for already.
  if (isErrorPage && tenancy.state === 'unknown')
    return
  try {
    await callTenancyHook(event, tenancy, tenant)
  }
  catch (error) {
    if (!isErrorPage)
      throw error
    console.error('[nuxt-tenancy] A tenancy hook failed while rendering the error page:', error)
  }
}
