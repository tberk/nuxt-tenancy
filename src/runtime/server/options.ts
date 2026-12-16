import { useRuntimeConfig } from 'nuxt/server'
// The headers cached route rules vary by, fixed at build time.
import { variedHeaders } from '#nuxt-tenancy/cache'
import { resolveOptions, TenancyConfigError } from '../shared/options'
import { getUnvariedHeaders } from '../shared/resolve'
import type { ModuleOptions, ResolvedTenancyOptions } from '../shared/types'

// Runtime config can be overridden by environment variables, so the options
// are validated again here, once per config object.
const resolved = new WeakMap<object, ResolvedTenancyOptions>()

/** The module options from runtime config, validated. */
export function getOptions(): ResolvedTenancyOptions {
  const config = useRuntimeConfig().tenancy as ModuleOptions
  let options = resolved.get(config)
  if (!options) {
    options = resolveOptions(config)
    checkCachedRoutes(options)
    resolved.set(config, options)
  }
  return options
}

/**
 * Cached route rules vary by the headers selected at build time. An
 * environment variable that makes the response depend on another
 * header, such as `NUXT_TENANCY_TRUST_FORWARDED_HOST`, would let one tenant's
 * cached page reach the others, so it fails every request instead.
 */
function checkCachedRoutes(options: ResolvedTenancyOptions): void {
  if (!variedHeaders)
    return
  const unvaried = getUnvariedHeaders(options, variedHeaders)
  if (unvaried.length)
    throw new TenancyConfigError(`The runtime options require cache variation by ${unvaried.map(header => `"${header}"`).join(', ')}, but cached route rules were built to vary only by ${variedHeaders.map(header => `"${header}"`).join(', ')}, so requests could share the wrong cached response. Set "trustForwardedHost", "trustForwardedProto" and "resolvers" in nuxt.config and build again.`)
}
