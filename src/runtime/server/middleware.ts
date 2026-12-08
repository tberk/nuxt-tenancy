import { createError, defineEventHandler, useRuntimeConfig } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
// The default export of the app's `server/tenancy.ts`, or `null` without one.
import tenantResolver from '#nuxt-tenancy/resolver'
import { normalizeHost } from '../shared/host'
import { isIgnoredPath } from '../shared/paths'
import { resolveOptions, TenancyConfigError } from '../shared/options'
import { getRequestHost, getTenantById, resolveUnmatched, runResolver } from '../shared/resolve'
import type { ModuleOptions, ResolvedTenancyOptions, Tenant, TenantResolution } from '../shared/types'
import { createTenantLookup } from './lookup'
import type { TenantLookup } from './lookup'

// Runtime config can be overridden by environment variables, so the options
// are validated again here, once per config object.
const resolved = new WeakMap<object, ResolvedTenancyOptions>()

function getOptions(): ResolvedTenancyOptions {
  const config = useRuntimeConfig().tenancy as ModuleOptions
  let options = resolved.get(config)
  if (!options) {
    options = resolveOptions(config)
    resolved.set(config, options)
  }
  return options
}

// One cache for the life of the server. Left unset when the resolver is
// invalid, so every request fails with the same error.
let lookup: TenantLookup | undefined

function getLookup(): TenantLookup {
  if (!tenantResolver)
    throw new TenancyConfigError('"resolvers" lists "async", but the app has no "server/tenancy" file with a resolver.')
  lookup ??= createTenantLookup(tenantResolver)
  return lookup
}

function getPathname(event: { url?: URL, req: Request }): string {
  if (event.url)
    return event.url.pathname
  try {
    return new URL(event.req.url).pathname
  }
  catch {
    // A request URL that does not parse is not one of the ignored paths.
    return ''
  }
}

interface Resolved {
  resolution: TenantResolution
  tenant: Readonly<Tenant> | null
}

async function resolveRequest(event: RequestEvent, options: ResolvedTenancyOptions): Promise<Resolved> {
  const host = normalizeHost(getRequestHost(event.req.headers, options))
  if (!host)
    return { resolution: { state: 'unknown', tenant: null, host: null, reason: 'malformed-host' }, tenant: null }

  const input = { header: options.resolvers.includes('header') ? event.req.headers.get(options.tenantHeader) : null }

  for (const name of options.resolvers) {
    if (name === 'async') {
      const found = await getLookup().lookup(host, event)
      if (found === null)
        continue
      const tenant = typeof found === 'string' ? getTenantById(found, options) : found
      return { resolution: { state: 'tenant', tenant: tenant.id, host, resolver: name }, tenant }
    }
    const id = runResolver(name, host, options, input)
    if (id !== null)
      return { resolution: { state: 'tenant', tenant: id, host, resolver: name }, tenant: getTenantById(id, options) }
  }

  return { resolution: resolveUnmatched(host, options), tenant: null }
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

  event.context.tenancy = result.resolution
  event.context.tenant = result.tenant

  if (result.resolution.state === 'unknown' && options.unknownTenant === '404' && !isErrorPage)
    throw createError({ status: 404, statusText: 'Unknown Host' })
})
