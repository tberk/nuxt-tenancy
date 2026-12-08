import { defineNuxtModule, useLogger } from '@nuxt/kit'
import { getOptionWarnings, resolveOptions } from './runtime/shared'
import type { ModuleOptions } from './runtime/shared'

export type { ModuleOptions, TenancyResolver, TenantResolution } from './runtime/shared'

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-tenancy',
    configKey: 'tenancy',
    compatibility: {
      nuxt: '>=4.6.0',
    },
  },
  // Defaults are merged with defu, which concatenates arrays, so list defaults
  // such as `resolvers` live in resolveOptions() instead of here.
  defaults: {},
  setup(options) {
    const logger = useLogger('nuxt-tenancy')

    // Fails the build on invalid options. The resolved options reach the
    // server in the next roadmap step.
    const resolved = resolveOptions(options)
    for (const warning of getOptionWarnings(resolved))
      logger.warn(warning)
  },
})
