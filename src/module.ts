import { relative, resolve } from 'node:path'
import type { Nuxt } from '@nuxt/schema'
import { addImports, addPlugin, addRouteMiddleware, addServerHandler, addServerImports, addServerPlugin, addServerTemplate, addTypeTemplate, createResolver, defineNuxtModule, findPath, getLayerDirectories, getNitroVersion, hasNuxtModule, useLogger } from '@nuxt/kit'
import { disableSitemapStaticCache, resolveCacheOptions, SITEMAP_STATIC_CONFIG, varyCacheRulesByHost } from './cache'
import type { CacheableRouteRule } from './cache'
import { setupDevtools } from './devtools'
import { checkScopePages, checkScopeRules, getCacheHeaders, getDefaultResolvers, getOptionWarnings, isOverrideEnabled, OVERRIDE_ENDPOINT, OVERRIDE_HEADER, PATH_TENANT_HEADER, resolveOptions, SCOPE_MIDDLEWARE, TENANCY_ENDPOINT, TenancyConfigError, withScopeMiddleware } from './runtime/shared'
import type { ModuleOptions } from './runtime/shared'

export type * from './runtime/types'

/** The file, in the server directory of the app or a layer, that holds the lookup resolver. */
const RESOLVER_FILE = 'tenancy'
const RESOLVER_EXTENSIONS = ['.ts', '.mts', '.js', '.mjs']
const RESOLVER_TEMPLATE = '#nuxt-tenancy/resolver'
const CACHE_TEMPLATE = '#nuxt-tenancy/cache'
const DISPATCH_TEMPLATE = '#nuxt-tenancy/dispatch'
const NITRO_TEMPLATE = '#nuxt-tenancy/nitro'
const OVERRIDE_TEMPLATE = '#nuxt-tenancy/override'
const RECORDER_TEMPLATE = '#nuxt-tenancy/recorder'

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-tenancy',
    configKey: 'tenancy',
    compatibility: {
      nuxt: '>=4.7.1',
    },
  },
  // Defaults are merged with defu, which concatenates arrays, so list defaults
  // such as `resolvers` live in resolveOptions() instead of here.
  defaults: {},
  async setup(options, nuxt) {
    const logger = useLogger('nuxt-tenancy')
    const resolver = createResolver(import.meta.url)

    // The app's own server directory wins over those of its layers.
    const serverDirs = getLayerDirectories(nuxt).map(dirs => dirs.server)
    const resolverFile = await findResolverFile(serverDirs)

    // Fails the build on invalid options. The cache and override options
    // apply at build time only, so they stay out of runtime config.
    const { cache, devOverride, ...requestOptions } = options
    const cacheOptions = resolveCacheOptions(cache)
    // The development override exists in `nuxt dev` only: a production build
    // holds none of its code.
    const overrideEnabled = isOverrideEnabled(devOverride, nuxt.options.dev)
    const resolved = resolveOptions({
      ...requestOptions,
      resolvers: requestOptions.resolvers ?? getDefaultResolvers({ lookup: !!resolverFile, tenants: requestOptions.tenants }),
    })
    if (requestOptions.wildcardSubdomains && resolverFile)
      throw new TenancyConfigError('"wildcardSubdomains" cannot be combined with a server/tenancy resolver.')
    for (const warning of getOptionWarnings(resolved))
      logger.warn(warning)

    if (resolved.resolvers.includes('lookup') && !resolverFile)
      throw new TenancyConfigError(`"resolvers" lists "lookup", but there is no "${RESOLVER_FILE}" file with a resolver in the server directory, such as "server/${RESOLVER_FILE}.ts".`)
    if (resolverFile && !resolved.tenants && resolved.resolvers.includes('lookup') && resolved.resolvers.includes('subdomain') && resolved.resolvers.indexOf('subdomain') < resolved.resolvers.indexOf('lookup'))
      logger.warn('"resolvers" lists "subdomain" before "lookup" with no "tenants" list, so every subdomain is a tenant and the lookup resolver never sees one. Look subdomains up in the resolver, with its `subdomain` argument, and leave "subdomain" out.')
    // Without a `tenants` list, the `path` resolver asks the lookup resolver.
    const pathLookup = resolved.resolvers.includes('path') && !resolved.tenants
    if (pathLookup && !resolverFile)
      throw new TenancyConfigError(`"resolvers" lists "path", which needs to know the tenants: any first path segment would be one otherwise. Set "tenants", or add a "${RESOLVER_FILE}" file with a resolver to the server directory, such as "server/${RESOLVER_FILE}.ts".`)
    if (resolverFile && !resolved.resolvers.includes('lookup') && !pathLookup)
      logger.warn(`"${relative(nuxt.options.rootDir, resolverFile)}" is not used, because "resolvers" does not list "lookup".`)

    // Requests of a tenant in the path are handled again without the prefix,
    // which Nitro v2 and v3 do differently.
    const nitroVersion = getNitroVersion(nuxt)
    addServerTemplate({
      filename: DISPATCH_TEMPLATE,
      getContents: () => `export { default } from ${JSON.stringify(resolver.resolve(`./runtime/server/dispatch/v${nitroVersion === 2 ? 2 : 3}`))}`,
    })
    // Nitro's storage and cached functions, for tenant storage.
    addServerTemplate({
      filename: NITRO_TEMPLATE,
      getContents: () => `export { default } from ${JSON.stringify(resolver.resolve(`./runtime/server/nitro/v${nitroVersion === 2 ? 2 : 3}`))}`,
    })

    addServerTemplate({
      filename: OVERRIDE_TEMPLATE,
      getContents: () => overrideEnabled
        ? `export { default } from ${JSON.stringify(resolver.resolve('./runtime/server/override'))}`
        : 'export default null',
    })

    if (resolved.resolvers.includes('path')) {
      // Pages that are not rendered per request get the prefix as their base URL.
      addServerPlugin(resolver.resolve('./runtime/server/plugin'))
      if (nuxt.options.dev)
        readBaseURLFromPage(nuxt)
    }

    addServerTemplate({
      filename: RESOLVER_TEMPLATE,
      getContents: () => resolverFile
        ? `export { default } from ${JSON.stringify(resolverFile)}`
        : 'export default null',
    })

    // The Vite dev server answers hosts it does not know with a 403. Allow the
    // root domains, their subdomains and the custom domains. Custom domains
    // that only the lookup resolver knows are up to the app.
    if (nuxt.options.dev)
      allowDevHosts(nuxt, [...resolved.rootDomains.map(domain => `.${domain}`), ...Object.keys(resolved.customDomains)])

    // Creating or removing the resolver file changes the build, so restart.
    if (nuxt.options.dev) {
      nuxt.hook('builder:watch', (event, relativePath) => {
        if (event !== 'add' && event !== 'unlink')
          return
        const path = resolve(nuxt.options.srcDir, relativePath)
        if (serverDirs.some(dir => RESOLVER_EXTENSIONS.some(extension => path === resolve(dir, RESOLVER_FILE + extension))))
          return nuxt.callHook('restart')
      })
    }

    // Private runtime config, so a deployment can override the options with
    // NUXT_TENANCY_* environment variables. The middleware validates again.
    // Internal: apps read the request's resolution, not this key.
    // The cast is needed because the runtime config type is inferred from the
    // app's own nuxt.config, where `tenants` may be missing rather than null.
    nuxt.options.runtimeConfig.tenancy = { ...resolved } as typeof nuxt.options.runtimeConfig.tenancy

    // The public types, also for augmenting tenant data:
    // `declare module '#tenancy' { ... }`.
    nuxt.options.alias['#tenancy'] = resolver.resolve('./runtime/types')

    // nuxt.config.ts takes tenant data in the `tenants` option, so the
    // context that checks it needs the same augmentation. Nuxt gives that
    // context neither the alias nor the declarations in shared/, where the
    // docs put it: both are copied over from the app's context.
    nuxt.hook('prepare:types', ({ tsConfig, nodeTsConfig }) => {
      const paths = tsConfig.compilerOptions?.paths?.['#tenancy']
      if (paths) {
        nodeTsConfig.compilerOptions ||= {}
        nodeTsConfig.compilerOptions.paths = { ...nodeTsConfig.compilerOptions.paths, '#tenancy': paths }
      }
      const sharedDeclarations = (tsConfig.include ?? []).filter(pattern => /(?:^|\/)shared\/\*\*\/\*\.d\.ts$/.test(pattern))
      nodeTsConfig.include = [...new Set([...(nodeTsConfig.include ?? []), ...sharedDeclarations])]
    })

    // The `tenancy` route rule is read by the server middleware. Its values
    // are checked once all modules have added their own route rules, and each
    // scope is written into the rule's `appMiddleware`, which is the part of
    // a route rule that Nuxt gives the app: the route middleware reads it
    // there, so a rule on a page's path also holds for navigation in the
    // browser.
    nuxt.hook('modules:done', () => {
      nuxt.hook('nitro:config', (nitroConfig) => {
        const { errors, warnings } = checkScopeRules(nitroConfig.routeRules ?? {})
        if (errors.length)
          throw new TenancyConfigError(errors.map(issue => issue.message).join(' '))
        for (const warning of warnings)
          logger.warn(warning.message)
        if (nitroConfig.routeRules)
          nitroConfig.routeRules = withScopeMiddleware(nitroConfig.routeRules)
      })
    })
    // Route rules that pages set with `defineRouteRules` reach Nitro later,
    // as an update of its config.
    nuxt.hook('nitro:init', (nitro) => {
      const updateConfig = nitro.updateConfig.bind(nitro)
      nitro.updateConfig = config => updateConfig(config.routeRules ? { ...config, routeRules: withScopeMiddleware(config.routeRules) } : config)
    })

    // The scope a page sets with `definePageMeta({ tenancy })` is read at
    // build time too, so a value that is not a scope fails the build like one
    // in a route rule. In development it is reported and the server stays up.
    const extractionKeys = (nuxt.options.experimental.extraPageMetaExtractionKeys ||= [])
    if (!extractionKeys.includes('tenancy'))
      extractionKeys.push('tenancy')
    nuxt.hook('pages:resolved', (pages) => {
      const errors = checkScopePages(pages, file => relative(nuxt.options.rootDir, file))
      if (!errors.length)
        return
      const message = errors.map(issue => issue.message).join(' ')
      if (!nuxt.options.dev)
        throw new TenancyConfigError(message)
      logger.error(message)
    })

    // The headers that cached route rules vary by, or `null` when no route
    // rule was changed. The server checks options overridden by environment
    // variables against it, as they cannot change the rules after the build.
    let variedHeaders: string[] | null = null
    addServerTemplate({
      filename: CACHE_TEMPLATE,
      getContents: () => `export const variedHeaders = ${JSON.stringify(variedHeaders)}`,
    })

    if (cacheOptions.varyByHost) {
      // Registered once all modules are set up, so route rules that other
      // modules add in their own `nitro:config` hooks are covered too.
      nuxt.hook('modules:done', () => {
        nuxt.hook('nitro:config', (nitroConfig) => {
          if (!nitroConfig.routeRules)
            return
          const headers = getCacheHeaders(resolved)
          // An overridden request has the real host, so its cache entry is
          // kept apart by the override, which the server sets as a header.
          const cacheHeaders = overrideEnabled ? [...headers, OVERRIDE_HEADER] : headers
          const { varied, isr } = varyCacheRulesByHost(nitroConfig.routeRules as Record<string, CacheableRouteRule>, {
            headers: cacheHeaders,
            varyHeader: getNitroVersion(nuxt) === 2,
            // Set by the server, so no cache in front of it can vary by it.
            // The URLs of tenants in the path differ there instead.
            internalHeaders: [PATH_TENANT_HEADER, OVERRIDE_HEADER],
          })
          variedHeaders = varied.length ? headers : null
          if (isr.length)
            logger.warn(`These route rules use \`isr\`, which the hosting platform caches outside Nitro, so nuxt-tenancy cannot add the host to its cache key: ${isr.join(', ')}. Check that your platform keeps one cache per host, or use \`swr\` or \`cache\` instead.`)
        })
      })
    }

    // @nuxtjs/sitemap keeps its own cache of sitemaps, keyed by the first
    // `X-Forwarded-Host` value or else the `Host` header. Any client can send
    // the first, and with the header resolver the second is the same for all
    // tenants, so one tenant's sitemap could be served to another.
    if (cacheOptions.varyByHost) {
      nuxt.hook('modules:done', () => {
        if (!hasNuxtModule('@nuxtjs/sitemap') || nuxt.options.dev)
          return
        // The part of its config that environment variables can override.
        const runtime = nuxt.options.runtimeConfig.sitemap as { cacheMaxAgeSeconds?: unknown } | undefined
        if (runtime && typeof runtime === 'object')
          runtime.cacheMaxAgeSeconds = 0
        // Registered now, so it runs after the hook where the module writes
        // the build-time part of its config.
        nuxt.hook('nitro:config', (nitroConfig) => {
          const source = nitroConfig.virtual?.[SITEMAP_STATIC_CONFIG]
          const disabled = disableSitemapStaticCache(source)
          if (disabled)
            nitroConfig.virtual![SITEMAP_STATIC_CONFIG] = disabled
          else
            logger.warn('Could not turn off the sitemap cache of @nuxtjs/sitemap, which can serve one tenant\'s sitemap to another. Set `sitemap.cacheMaxAgeSeconds` to 0 in nuxt.config.')
        })
        logger.info('The sitemap cache of @nuxtjs/sitemap is turned off, as it is not kept apart per tenant.')
      })
    }

    // The tenant must be resolved before the app's own server middleware runs,
    // so it can call getTenant(event). Nitro v2 and v3 run the middleware they
    // scan from server directories before middleware that modules register, and
    // have no option to change that, so the module's middleware is placed first
    // in the scanned list, including after Nitro scans again on a rebuild.
    nuxt.hook('nitro:init', (nitro) => {
      const middleware = { middleware: true, handler: resolver.resolve('./runtime/server/middleware') }
      let scanned = nitro.scannedHandlers
      Object.defineProperty(nitro, 'scannedHandlers', {
        configurable: true,
        enumerable: true,
        get: () => [middleware, ...scanned],
        set: (handlers: typeof scanned) => {
          scanned = handlers
        },
      })
    })

    // A request outside the scope of its route rule is answered with a 404 by
    // a second middleware, which must be the last one: the request then
    // passes all other server middleware first, as one for a URL that matches
    // nothing does. Nitro runs the middleware of modules in the order of this
    // list, after the scanned ones, so it is added once Nitro has its config
    // from every module.
    nuxt.hook('modules:done', () => {
      nuxt.hook('nitro:init', (nitro) => {
        nitro.options.handlers.push({ middleware: true, handler: resolver.resolve('./runtime/server/scope') })
      })
    })

    // The app asks this endpoint for the tenant when the page carries none,
    // with `ssr: false` and on prerendered pages.
    addServerHandler({
      route: TENANCY_ENDPOINT,
      method: 'get',
      handler: resolver.resolve('./runtime/server/routes/tenancy'),
    })

    // Sets and clears the development override, in `nuxt dev` only.
    if (overrideEnabled) {
      addServerHandler({
        route: OVERRIDE_ENDPOINT,
        method: 'get',
        handler: resolver.resolve('./runtime/server/routes/override'),
      })
    }

    addPlugin(resolver.resolve('./runtime/app/plugin'))

    // The Tenancy tab of Nuxt DevTools v4, in `nuxt dev` only. Whether the
    // app has it is known once every module is set up, and the server is
    // built after that: it records its resolutions for the tab's Requests
    // view only then, and no other build holds the recording's code.
    const devtools = setupDevtools(nuxt, resolver)
    addServerTemplate({
      filename: RECORDER_TEMPLATE,
      getContents: () => devtools.active
        ? `export { default } from ${JSON.stringify(resolver.resolve('./runtime/server/recorder'))}`
        : 'export default null',
    })

    // Checks the scope of a route, from `definePageMeta({ tenancy })` and from
    // the `tenancy` route rules of its path, on a server render and on
    // navigation in the browser.
    addRouteMiddleware({
      name: 'nuxt-tenancy-scope',
      path: resolver.resolve('./runtime/app/middleware'),
      global: true,
    })
    // The names that carry the scope of a route rule to the app.
    for (const name of Object.values(SCOPE_MIDDLEWARE))
      addRouteMiddleware({ name, path: resolver.resolve('./runtime/app/scope-rule') })

    addImports(['useTenant', 'useTenancy', 'useRequiredTenant', 'useTenancyScopes'].map(name => ({
      name,
      from: resolver.resolve('./runtime/app/composables'),
    })))

    addServerImports([
      ...['getTenant', 'requireTenant', 'getTenants', 'getTenancy', 'resolveTenancy'].map(name => ({
        name,
        from: resolver.resolve('./runtime/server/context'),
      })),
      { name: 'defineTenantResolver', from: resolver.resolve('./runtime/server/lookup') },
      { name: 'getTenantUrl', from: resolver.resolve('./runtime/server/url') },
      { name: 'tenantFetchAs', from: resolver.resolve('./runtime/server/fetch') },
      { name: 'tenantFetch', from: resolver.resolve('./runtime/server/fetch') },
      { name: 'runWithTenant', from: resolver.resolve('./runtime/server/tenant-context') },
      ...['invalidateTenant', 'clearTenantCache', 'getTenantCacheStats'].map(name => ({
        name,
        from: resolver.resolve('./runtime/server/resolver'),
      })),
      ...['useTenantStorage', 'tenantStorageKey', 'defineTenantCachedFunction'].map(name => ({
        name,
        from: resolver.resolve('./runtime/server/storage'),
      })),
    ])

    addTypeTemplate({
      filename: 'types/nuxt-tenancy.d.ts',
      getContents: () => `import type { Tenancy, TenancyResolvedContext, TenancyScope, TenancyState, TenancyUnknownContext, Tenant } from '#tenancy'

declare module 'nuxt/schema' {
  interface RequestEventContext {
    /** The request's tenant, set by nuxt-tenancy. \`null\` when there is none. */
    tenant?: Tenant | null
    /** How the request's host resolved, set by nuxt-tenancy. */
    tenancy?: Tenancy
  }

  interface NuxtServerHooks {
    /**
     * Called once a request resolved to a tenant or the apex, before the
     * app's own server middleware runs. Set up per-tenant services here.
     */
    'tenancy:resolved': (context: TenancyResolvedContext) => void | Promise<void>
    /** Called when a request's host is neither a tenant nor the apex. */
    'tenancy:unknown': (context: TenancyUnknownContext) => void | Promise<void>
  }
}

declare module '#app' {
  interface RuntimeNuxtHooks {
    /**
     * Called once the app knows the request's tenant: on the server, and in
     * the browser after hydration or once the tenant is fetched, on
     * prerendered and \`ssr: false\` pages.
     */
    'tenancy:resolved': (state: TenancyState) => void | Promise<void>
  }

  interface PageMeta {
    /**
     * Which requests the page is served to: \`'tenant'\` for requests that
     * resolved to a tenant, \`'apex'\` for the root domains and their
     * \`apexSubdomains\`, \`'any'\` for every request. A request outside the
     * scope gets the 404 page. A child page's value overrides its parent's.
     */
    tenancy?: TenancyScope
  }
}

export {}
`,
    }, { nitro: true, nuxt: true })

    // The `tenancy` route rule, as it is configured and as the app reads it.
    // Also for the context that checks nuxt.config, where route rules are
    // written, which has no `#tenancy` alias: the type is imported by path.
    // Both names of the schema package are augmented, as Nuxt does itself.
    const scopeType = `import(${JSON.stringify(resolver.resolve('./runtime/types'))}).TenancyScope`
    const routeRuleTypes = `  interface RouteRuleConfigExtensions {
    /**
     * Which requests the matched routes are served to: \`'tenant'\` for
     * requests that resolved to a tenant, \`'apex'\` for the root domains and
     * their \`apexSubdomains\`, \`'any'\` for every request. A request outside
     * the scope gets a 404.
     */
    tenancy?: ${scopeType}
  }

  interface AppRouteRulesExtensions {
    /** Which requests the matched route is served to, set by nuxt-tenancy. */
    tenancy?: ${scopeType}
  }`
    addTypeTemplate({
      filename: 'types/nuxt-tenancy-route-rules.d.ts',
      getContents: () => `declare module '@nuxt/schema' {
${routeRuleTypes}
}

declare module 'nuxt/schema' {
${routeRuleTypes}
}

export {}
`,
    }, { nitro: true, nuxt: true, node: true })

    addTypeTemplate({
      filename: 'types/nuxt-tenancy-resolver.d.ts',
      getContents: () => `declare module '${RESOLVER_TEMPLATE}' {
  const resolver: import(${JSON.stringify(resolver.resolve('./runtime/server/lookup'))}).TenantResolverDefinition | ((...args: any[]) => unknown) | null
  export default resolver
}

declare module '${DISPATCH_TEMPLATE}' {
  const dispatcher: import(${JSON.stringify(resolver.resolve('./runtime/server/dispatch/types'))}).PathDispatcher
  export default dispatcher
}

declare module '${NITRO_TEMPLATE}' {
  const runtime: import(${JSON.stringify(resolver.resolve('./runtime/server/nitro/types'))}).NitroRuntime
  export default runtime
}

declare module '${OVERRIDE_TEMPLATE}' {
  /** The development override in \`nuxt dev\`, or \`null\` in a production build. */
  const devOverride: import(${JSON.stringify(resolver.resolve('./runtime/server/override'))}).DevOverride | null
  export default devOverride
}

declare module '${RECORDER_TEMPLATE}' {
  /** The recording of the DevTools tab's Requests view in \`nuxt dev\`, or \`null\` in any other build. */
  const recorder: import(${JSON.stringify(resolver.resolve('./runtime/server/recorder'))}).Recorder | null
  export default recorder
}

declare module '${CACHE_TEMPLATE}' {
  /** The headers cached route rules vary by, or \`null\` when no rule caches. */
  export const variedHeaders: string[] | null
}
`,
    }, { nitro: true, nuxt: true })
  },
})

/**
 * In development Nuxt builds the app's base URL into the browser bundle, and
 * in production the browser reads it from the page. A tenant in the path gets
 * its prefix as the base URL through the page, so the template that holds the
 * base URL is made to read the page in development too.
 */
function readBaseURLFromPage(nuxt: Nuxt): void {
  const STATIC = 'const getAppConfig = () => ('
  nuxt.hook('app:templates', (app) => {
    const template = app.templates.find(template => template.filename === 'paths.mjs')
    const getContents = template?.getContents
    if (!template || !getContents)
      return
    template.getContents = async (data) => {
      const contents = await getContents(data)
      return contents.replace(STATIC, `const getAppConfig = () => (import.meta.client && window.__NUXT__?.config?.app) || (`)
    }
  })
}

/** Add hosts to the Vite dev server's `allowedHosts`, unless it allows every host. */
function allowDevHosts(nuxt: Nuxt, hosts: string[]): void {
  const server = (nuxt.options.vite.server ??= {})
  if (server.allowedHosts === true || !hosts.length)
    return
  server.allowedHosts = [...new Set([...(server.allowedHosts ?? []), ...hosts])]
}

/** The resolver file in the first server directory that has one, or `null`. */
async function findResolverFile(serverDirs: string[]): Promise<string | null> {
  for (const dir of serverDirs) {
    const file = await findPath(resolve(dir, RESOLVER_FILE), { extensions: RESOLVER_EXTENSIONS }, 'file')
    if (file)
      return file
  }
  return null
}
