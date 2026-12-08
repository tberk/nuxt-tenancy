import { createError, defineEventHandler, useRuntimeConfig } from 'nuxt/server'
import { isIgnoredPath } from '../shared/paths'
import { resolveOptions } from '../shared/options'
import { getTenantById, resolveTenant } from '../shared/resolve'
import type { ModuleOptions, ResolvedTenancyOptions } from '../shared/types'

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

// Nuxt renders its error page through an internal request to this path, with
// the original headers. Throwing there again would turn a 404 into a 500.
const NUXT_ERROR_PATH = '/__nuxt_error'

export default defineEventHandler((event) => {
  // Prerendered pages are served to every host, so they are rendered with no
  // tenant. The app resolves the tenant in the browser after hydration.
  if (import.meta.prerender)
    return

  const options = getOptions()
  const pathname = getPathname(event)

  if (isIgnoredPath(pathname, options.ignorePaths))
    return

  const resolution = resolveTenant(event.req.headers.get('host'), options)
  event.context.tenancy = resolution
  event.context.tenant = resolution.state === 'tenant' ? getTenantById(resolution.tenant, options) : null

  if (resolution.state === 'unknown' && options.unknownTenant === '404' && pathname !== NUXT_ERROR_PATH)
    throw createError({ status: 404, statusText: 'Unknown Host' })
})
