import { createError, defineEventHandler } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
// The default export of the app's `server/tenancy.ts`, or `null` without one.
import tenantResolver from '#nuxt-tenancy/resolver'
import { normalizeHost } from '../shared/host'
import { isIgnoredPath } from '../shared/paths'
import { TenancyConfigError } from '../shared/options'
import { getRequestHost, getTenantById, matchHost, resolveUnmatched, runResolver } from '../shared/resolve'
import type { ResolvedTenancyOptions, Tenancy, Tenant } from '../shared/types'
import { applyTenantSiteConfig } from './site-config'
import { createTenantLookup } from './lookup'
import type { TenantLookup } from './lookup'
import { getOptions } from './options'

// One cache for the life of the server. Left unset when the resolver is
// invalid, so every request fails with the same error.
let lookup: TenantLookup | undefined

function getLookup(): TenantLookup {
  if (!tenantResolver)
    throw new TenancyConfigError('"resolvers" lists "lookup", but the app has no "server/tenancy" file with a resolver.')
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

async function resolveRequest(event: RequestEvent, options: ResolvedTenancyOptions): Promise<Resolved> {
  const rawHost = readRequestHost(event, options)
  const host = normalizeHost(rawHost)
  if (!host)
    return { tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }, tenant: null, rawHost: null }

  const input = { header: options.resolvers.includes('header') ? event.req.headers.get(options.tenantHeader) : null }

  for (const name of options.resolvers) {
    if (name === 'lookup') {
      const found = await getLookup().lookup(host, event, matchHost(host, options.rootDomains))
      if (found === null)
        continue
      const tenant = typeof found === 'string' ? getTenantById(found, options) : found
      return { tenancy: { state: 'tenant', tenantId: tenant.id, host, resolver: name }, tenant, rawHost }
    }
    const id = runResolver(name, host, options, input)
    if (id !== null)
      return { tenancy: { state: 'tenant', tenantId: id, host, resolver: name }, tenant: getTenantById(id, options), rawHost }
  }

  return { tenancy: resolveUnmatched(host, options), tenant: null, rawHost }
}

// Nuxt renders its error page through an internal request to this path, with
// the original headers. Throwing there again would turn a 404 into a 500.
const NUXT_ERROR_PATH = '/__nuxt_error'

export default defineEventHandler(async (event) => {
  // Prerendered pages are served to every host, so they are rendered with no
  // tenant. The app resolves the tenant in the browser after hydration.
  if (import.meta.prerender)
    return

  const options = getOptions()
  const pathname = getPathname(event)

  if (isIgnoredPath(pathname, options.ignorePaths))
    return

  const isErrorPage = pathname === NUXT_ERROR_PATH

  let result: Resolved
  try {
    result = await resolveRequest(event, options)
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

  if (result.tenant && result.tenancy.state === 'tenant' && options.siteConfig)
    applyTenantSiteConfig(event, result.tenant, result.tenancy, result.rawHost)

  if (result.tenancy.state === 'unknown' && options.unknownHost === '404' && !isErrorPage)
    throw createError({ status: 404, statusText: 'Unknown Host' })
})
