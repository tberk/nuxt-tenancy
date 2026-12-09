import { createError, defineEventHandler } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
// The default export of the app's `server/tenancy.ts`, or `null` without one.
import tenantResolver from '#nuxt-tenancy/resolver'
// How a request is handled again without a tenant's path prefix, per Nitro version.
import dispatcher from '#nuxt-tenancy/dispatch'
import { normalizeHost } from '../shared/host'
import { isIgnoredPath } from '../shared/paths'
import { TenancyConfigError } from '../shared/options'
import { getPathSegment, getRequestHost, getTenantById, matchHost, PATH_TENANT_HEADER, resolveUnmatched, runResolver, stripPathPrefix } from '../shared/resolve'
import type { ResolvedTenancyOptions, Tenancy, Tenant } from '../shared/types'
import { applyTenantSiteConfig } from './site-config'
import { createTenantLookup } from './lookup'
import type { TenantLookup } from './lookup'
import type { PathTenancy } from './dispatch/types'
import { getOptions } from './options'

// One cache for the life of the server. Left unset when the resolver is
// invalid, so every request fails with the same error.
let lookup: TenantLookup | undefined

function getLookup(): TenantLookup {
  if (!tenantResolver)
    throw new TenancyConfigError('"resolvers" lists "lookup", or "path" with no "tenants" list, but the app has no "server/tenancy" file with a resolver.')
  lookup ??= createTenantLookup(tenantResolver)
  return lookup
}

function getPathname(event: { url?: URL, req: Request }): string {
  // Reading `event.url` parses the request URL, which throws when the `Host`
  // header is malformed, such as a port out of range or a list of hosts.
  try {
    if (event.url)
      return event.url.pathname
    return new URL(event.req.url).pathname
  }
  catch {
    // A request URL that does not parse is not one of the ignored paths.
    return ''
  }
}

interface Resolved {
  tenancy: Tenancy
  tenant: Readonly<Tenant> | null
  /** The host as the request sent it, with its port. `null` when malformed. */
  rawHost: string | null
}

/**
 * The raw host of the request. On Nitro v2 the event builds its `Request` from
 * the `Host` header on first use, which throws for a host that makes no URL,
 * such as one with a port out of range. That is a malformed host, not an error.
 */
function readRequestHost(event: RequestEvent, options: ResolvedTenancyOptions): string | null {
  try {
    return getRequestHost(event.req.headers, options)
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

async function resolveRequest(event: RequestEvent, options: ResolvedTenancyOptions, path: string | null): Promise<Resolved> {
  const rawHost = readRequestHost(event, options)
  const host = normalizeHost(rawHost)
  if (!host)
    return { tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }, tenant: null, rawHost: null }

  const input = {
    header: options.resolvers.includes('header') ? event.req.headers.get(options.tenantHeader) : null,
    path,
  }

  for (const name of options.resolvers) {
    if (name === 'lookup') {
      const found = await getLookup().lookup(host, event, matchHost(host, options.rootDomains))
      if (found === null)
        continue
      const tenant = typeof found === 'string' ? getTenantById(found, options) : found
      return { tenancy: { state: 'tenant', tenantId: tenant.id, host, resolver: name }, tenant, rawHost }
    }
    if (name === 'path') {
      // Only on a root domain, so every other host is still checked.
      if (!input.path || !options.rootDomains.includes(host))
        continue
      const pathPrefix = `/${input.path}`
      // With a `tenants` list the segment is one of them. Without one, the
      // lookup resolver says whether the segment is a tenant.
      const found = options.tenants
        ? runResolver(name, host, options, input)
        : await getLookup().lookup(host, event, { rootDomain: host, subdomain: null, path: input.path })
      if (found === null)
        continue
      const tenant = typeof found === 'string' ? getTenantById(found, options) : found
      return { tenancy: { state: 'tenant', tenantId: tenant.id, host, resolver: name, pathPrefix }, tenant, rawHost }
    }
    const id = runResolver(name, host, options, input)
    if (id !== null)
      return { tenancy: { state: 'tenant', tenantId: id, host, resolver: name }, tenant: getTenantById(id, options), rawHost }
  }

  return { tenancy: resolveUnmatched(host, options), tenant: null, rawHost }
}

export default defineEventHandler(async (event) => {
  // Prerendered pages are served to every host, so they are rendered with no
  // tenant. The app resolves the tenant in the browser after hydration.
  if (import.meta.prerender)
    return

  const options = getOptions()
  const usesPath = options.resolvers.includes('path')

  // A request of a tenant in the path that comes from inside the server: it
  // was dispatched below without the prefix, or the tenant's page fetched it
  // while rendering. It has no prefix to find the tenant by.
  const carried = usesPath ? dispatcher.getCarried(event) : null
  if (carried) {
    event.context.tenancy = carried.tenancy
    event.context.tenant = carried.tenant
    dispatcher.setRequestHeader(event, PATH_TENANT_HEADER, carried.tenancy.pathPrefix.slice(1))
    dispatcher.setBaseURL(event, carried)
    if (options.siteConfig)
      applyTenantSiteConfig(event, carried.tenant, carried.tenancy, readRequestHost(event, options))
    return
  }

  const pathname = getPathname(event)

  // Route caches vary by the header, so a value from a client must not stay.
  let segment: string | null = null
  if (usesPath) {
    segment = readPathSegment(pathname, readHeader(event, PATH_TENANT_HEADER))
    dispatcher.setRequestHeader(event, PATH_TENANT_HEADER, null)
  }

  if (isIgnoredPath(pathname, options.ignorePaths))
    return

  const isErrorPage = pathname === NUXT_ERROR_PATH

  let result: Resolved
  try {
    result = await resolveRequest(event, options, segment)
  }
  catch (error) {
    // The error page of a failed resolution renders without a tenant.
    if (isErrorPage)
      return
    if (error instanceof TenancyConfigError)
      throw error
    console.error('[nuxt-tenancy] The tenant resolver failed:', error)
    throw createError({ status: 500, statusText: 'Tenant Resolution Failed' })
  }

  event.context.tenancy = result.tenancy
  event.context.tenant = result.tenant

  if (result.tenant && result.tenancy.state === 'tenant' && result.tenancy.pathPrefix) {
    const found = { tenancy: result.tenancy as PathTenancy['tenancy'], tenant: result.tenant }
    // The error page is requested by its own path, with no prefix to remove.
    if (!isErrorPage)
      return dispatcher.dispatch(event, stripPathPrefix(pathname, result.tenancy.pathPrefix), found)
    dispatcher.setRequestHeader(event, PATH_TENANT_HEADER, result.tenancy.pathPrefix.slice(1))
    dispatcher.setBaseURL(event, found)
  }

  if (result.tenant && result.tenancy.state === 'tenant' && options.siteConfig)
    applyTenantSiteConfig(event, result.tenant, result.tenancy, result.rawHost)

  if (result.tenancy.state === 'unknown' && options.unknownHost === '404' && !isErrorPage)
    throw createError({ status: 404, statusText: 'Unknown Host' })
})
