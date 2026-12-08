import { addServerHandler, addServerImports, addTypeTemplate, createResolver, defineNuxtModule, useLogger } from '@nuxt/kit'
import { getOptionWarnings, resolveOptions } from './runtime/shared'
import type { ModuleOptions } from './runtime/shared'

export type { ModuleOptions, Tenant, TenancyResolver, TenantResolution, UnknownTenantMode } from './runtime/shared'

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
  setup(options, nuxt) {
    const logger = useLogger('nuxt-tenancy')
    const resolver = createResolver(import.meta.url)

    // Fails the build on invalid options.
    const resolved = resolveOptions(options)
    for (const warning of getOptionWarnings(resolved))
      logger.warn(warning)

    // Private runtime config, so a deployment can override the options with
    // NUXT_TENANCY_* environment variables. The middleware validates again.
    // The cast is needed because the runtime config type is inferred from the
    // app's own nuxt.config, where `tenants` may be missing rather than null.
    nuxt.options.runtimeConfig.tenancy = { ...resolved } as typeof nuxt.options.runtimeConfig.tenancy

    addServerHandler({
      middleware: true,
      handler: resolver.resolve('./runtime/server/middleware'),
    })

    addServerImports(['getTenant', 'requireTenant', 'getTenancy'].map(name => ({
      name,
      from: resolver.resolve('./runtime/server/context'),
    })))

    addTypeTemplate({
      filename: 'types/nuxt-tenancy.d.ts',
      getContents: () => `import type { Tenant, TenantResolution } from ${JSON.stringify(resolver.resolve('./runtime/shared/types'))}

declare module 'nuxt/schema' {
  interface RequestEventContext {
    /** The request's tenant, set by nuxt-tenancy. \`null\` when there is none. */
    tenant?: Tenant | null
    /** How the request's host resolved, set by nuxt-tenancy. */
    tenancy?: TenantResolution
  }
}

export {}
`,
    }, { nitro: true, nuxt: true })
  },
})
