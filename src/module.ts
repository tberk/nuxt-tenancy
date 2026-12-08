import { addImports, addPlugin, addServerHandler, addServerImports, addTypeTemplate, createResolver, defineNuxtModule, getNitroVersion, useLogger } from '@nuxt/kit'
import { resolveCacheOptions, varyCacheRulesByHost } from './cache'
import type { CacheableRouteRule } from './cache'
import { getOptionWarnings, resolveOptions } from './runtime/shared'
import type { ModuleOptions } from './runtime/shared'

export type { ModuleOptions, PublicTenant, Tenant, TenantData, TenantDefinition, TenantPublicData, TenancyCacheOptions, TenancyResolver, TenantResolution, UnknownTenantMode } from './runtime/shared'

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

    // Fails the build on invalid options. The cache options apply at build
    // time only, so they stay out of runtime config.
    const { cache, ...requestOptions } = options
    const cacheOptions = resolveCacheOptions(cache)
    const resolved = resolveOptions(requestOptions)
    for (const warning of getOptionWarnings(resolved))
      logger.warn(warning)

    // Private runtime config, so a deployment can override the options with
    // NUXT_TENANCY_* environment variables. The middleware validates again.
    // The cast is needed because the runtime config type is inferred from the
    // app's own nuxt.config, where `tenants` may be missing rather than null.
    nuxt.options.runtimeConfig.tenancy = { ...resolved } as typeof nuxt.options.runtimeConfig.tenancy

    // Types for augmenting tenant data: `declare module '#tenancy' { ... }`.
    nuxt.options.alias['#tenancy'] = resolver.resolve('./runtime/shared/types')

    if (cacheOptions.varyByHost) {
      // Registered once all modules are set up, so route rules that other
      // modules add in their own `nitro:config` hooks are covered too.
      nuxt.hook('modules:done', () => {
        nuxt.hook('nitro:config', (nitroConfig) => {
          if (!nitroConfig.routeRules)
            return
          const { isr } = varyCacheRulesByHost(nitroConfig.routeRules as Record<string, CacheableRouteRule>, {
            varyHeader: getNitroVersion(nuxt) === 2,
          })
          if (isr.length)
            logger.warn(`These route rules use \`isr\`, which the hosting platform caches outside Nitro, so nuxt-tenancy cannot add the host to its cache key: ${isr.join(', ')}. Check that your platform keeps one cache per host, or use \`swr\` or \`cache\` instead.`)
        })
      })
    }

    addServerHandler({
      middleware: true,
      handler: resolver.resolve('./runtime/server/middleware'),
    })

    // The app asks this endpoint for the tenant when the page carries none,
    // with `ssr: false` and on prerendered pages.
    addServerHandler({
      route: '/_tenancy',
      method: 'get',
      handler: resolver.resolve('./runtime/server/routes/tenancy'),
    })

    addPlugin(resolver.resolve('./runtime/app/plugin'))

    addImports(['useTenant', 'useTenancy', 'requireTenant'].map(name => ({
      name,
      from: resolver.resolve('./runtime/app/composables'),
    })))

    addServerImports(['getTenant', 'requireTenant', 'getTenancy'].map(name => ({
      name,
      from: resolver.resolve('./runtime/server/context'),
    })))

    addTypeTemplate({
      filename: 'types/nuxt-tenancy.d.ts',
      getContents: () => `import type { Tenant, TenantResolution } from '#tenancy'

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
