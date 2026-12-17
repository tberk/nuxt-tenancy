import { isPlainObject } from './directory'
import { resolveOptions, TenancyConfigError } from './options'
import { isIgnoredPath } from './paths'
import { getUnvariedHeaders } from './resolve'
import type { ModuleOptions, ResolvedTenancyOptions } from './types'

export interface BuildCapabilities {
  lookup: boolean
  hasTenantList: boolean
  ignorePaths: string[]
}

/** Recompile serializable runtime config against capabilities fixed in the server bundle. */
export function resolveDeployment(config: unknown, capabilities: BuildCapabilities, variedHeaders: string[] | null): ResolvedTenancyOptions {
  if (!isPlainObject(config))
    throw new TenancyConfigError('Expected a tenancy configuration object.')
  // Nuxt can serialize an omitted list as ''. A build with a list, even [], must keep one.
  if (capabilities.hasTenantList && !Array.isArray(config.tenants))
    throw new TenancyConfigError('This build requires a "tenants" list. Supply a JSON array or [] to clear it.')
  const input = config.tenants === null || config.tenants === '' ? { ...config, tenants: undefined } : config
  const options = resolveOptions(input as ModuleOptions, capabilities.lookup)
  if (!capabilities.lookup && options.resolvers.includes('lookup'))
    throw new TenancyConfigError('Lookup requires a server/tenancy resolver at build time.')

  if (options.ignorePaths.some(path => !isIgnoredPath(path, capabilities.ignorePaths)))
    throw new TenancyConfigError('New exclusions can bypass scoped routes. Set "ignorePaths" in nuxt.config and rebuild.')

  if (variedHeaders) {
    const missing = getUnvariedHeaders(options, variedHeaders)
    if (missing.length)
      throw new TenancyConfigError(`Cached route rules lack variation by ${missing.join(', ')}. Set the trust and resolver options in nuxt.config and rebuild.`)
  }
  return options
}
