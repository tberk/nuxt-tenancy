import { useRuntimeConfig } from 'nuxt/server'
// The headers cached route rules vary by, fixed at build time.
import { capabilities, variedHeaders } from '#nuxt-tenancy/cache'
import { resolveDeployment } from '../shared/deployment'
import type { ModuleOptions, ResolvedTenancyOptions } from '../shared/types'

// Runtime config can be overridden by environment variables, so the options
// are validated again here, once per config object.
const resolved = new WeakMap<object, ResolvedTenancyOptions>()

/** The module options from runtime config, validated. */
export function getOptions(): ResolvedTenancyOptions {
  const config = useRuntimeConfig().tenancy as ModuleOptions
  let options = resolved.get(config)
  if (!options) {
    options = resolveDeployment(config, capabilities, variedHeaders)
    resolved.set(config, options)
  }
  return options
}
