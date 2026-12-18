import { useRuntimeConfig } from 'nuxt/server'
// The headers cached route rules vary by, fixed at build time.
import { capabilities, variedHeaders } from '#nuxt-tenancy/cache'
import { resolveDeployment } from '../shared/deployment'
import { removedOptions, TenancyConfigError } from '../shared/options'
import type { ModuleOptions, ResolvedTenancyOptions } from '../shared/types'

// Runtime config can be overridden by environment variables, so the options
// are validated again here, once per config object.
const resolved = new WeakMap<object, ResolvedTenancyOptions>()

/** The module options from runtime config, validated. */
export function getOptions(): ResolvedTenancyOptions {
  const config = useRuntimeConfig().tenancy as ModuleOptions
  let options = resolved.get(config)
  if (!options) {
    // Nitro can discard environment keys absent from the built runtime schema.
    for (const [key, message] of Object.entries(removedOptions)) {
      const suffix = key.replace(/[A-Z]/g, '_$&').toUpperCase()
      if (process.env[`NUXT_TENANCY_${suffix}`] !== undefined || process.env[`NITRO_TENANCY_${suffix}`] !== undefined)
        throw new TenancyConfigError(message)
    }
    options = resolveDeployment(config, capabilities, variedHeaders)
    resolved.set(config, options)
  }
  return options
}
