import { existsSync, readdirSync } from 'node:fs'
import { createResolver, defineNuxtModule, getNitroVersion } from '@nuxt/kit'

const name = '@nuxtjs/sitemap'

// This small app has no other cached or prerendered routes. Refuse even
// ambiguous patterns, including rules on the local source endpoints.
function checkRules(rules: Record<string, Record<string, unknown>>) {
  for (const [path, rule] of Object.entries(rules)) {
    if (path.startsWith('/_nuxt/'))
      continue
    for (const key of ['cache', 'swr', 'isr', 'prerender', 'proxy']) {
      if (rule[key] !== undefined && rule[key] !== false)
        throw new Error(`Unsafe sitemap ${key} at ${path}`)
    }
    // Multi-sitemap mode redirects the fixed entry to the fixed index.
    const redirect = rule.redirect as string | { to: string } | undefined
    if (redirect && (path !== '/sitemap.xml' || (typeof redirect === 'string' ? redirect : redirect.to) !== '/app/sitemap_index.xml'))
      throw new Error(`Unsafe sitemap redirect at ${path}`)
    const headers = rule.headers as Record<string, string> | undefined
    if (Object.keys(headers ?? {}).some(key => /^(?:cache-control|x-sitemap-prerendered)$/i.test(key)))
      throw new Error(`Unsafe sitemap headers at ${path}`)
  }
}

export default defineNuxtModule({
  setup(_, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    nuxt.hook('modules:done', async () => {
      // Dev forces both generated copies to 0 even for an unsafe production
      // option. Re-resolve the explicit registration against merged layers.
      const registrations = nuxt.options.modules.filter(m => (Array.isArray(m) ? m[0] : m) === name)
      const installed = nuxt.options._installedModules.filter(m => m.meta.name === name)
      const entry = registrations[0]
      const mod = installed[0]
      if (registrations.length !== 1 || installed.length !== 1 || mod?.meta.version !== '9.4.0' || !mod.module.getOptions)
        throw new Error('Unverified Sitemap registration')
      const options = await mod.module.getOptions(Array.isArray(entry) ? entry[1] : {}, nuxt)
      if (options.cacheMaxAgeSeconds !== false)
        throw new Error('Require sitemap.cacheMaxAgeSeconds: false')
      if (nuxt.options._installedModules.find(m => m.meta.name === 'nuxt-site-config')?.meta.version !== '5.2.0')
        throw new Error('Unverified Site Config')
      if (!options.enabled || options.zeroRuntime || options.experimentalWarmUp || options.sitemapName !== 'sitemap.xml'
        || options.experimentalStreaming || options.experimentalCompression || options.debug
        || options.sitemapsPathPrefix !== '/__sitemap__/' || nuxt.options._generate)
        throw new Error('Unverified Sitemap generation')

      // Only the app hook supplies local feeds. Arbitrary fetch options can
      // override the host even when the incoming headers agree.
      const maps = options.sitemaps
      const catalog = maps?.catalog
      if (options.excludeAppSources !== true || options.sources.length || !Array.isArray(options.urls)
        || options.urls.length || options.appendSitemaps?.length)
        throw new Error('Unverified Sitemap sources')
      if (maps && (Object.keys(maps).length !== 1 || catalog?.chunks !== 1 || Object.keys(catalog).length !== 1))
        throw new Error('Unverified Sitemap sources')

      function check(config: Record<string, unknown>) {
        const sitemap = config.sitemap as { cacheMaxAgeSeconds?: unknown } | undefined
        if (sitemap?.cacheMaxAgeSeconds !== (nuxt.options.dev ? 0 : false))
          throw new Error('Unsafe generated Sitemap cache')
      }
      check(nuxt.options.runtimeConfig)
      nuxt.hook('nitro:config', (config) => {
        if (typeof config.virtual?.['#sitemap-virtual/static-config.mjs'] !== 'string')
          throw new Error('Unverified Sitemap build config')
        if (getNitroVersion(nuxt) === 3)
          config.plugins = [resolve('./server/isolate'), ...config.plugins ?? []]
        for (const asset of config.publicAssets ?? []) {
          if (existsSync(asset.dir) && readdirSync(asset.dir, { recursive: true }).some(file => /sitemap|feeds/i.test(file)))
            throw new Error('Unsafe sitemap public asset')
        }
        checkRules(config.routeRules ?? {})
        if (config.prerender?.routes?.length || config.prerender?.crawlLinks)
          throw new Error('Unsafe sitemap prerender')
      })
      nuxt.hook('nitro:init', (nitro) => {
        check(nitro.options.runtimeConfig)
        nitro.hooks.hook('prerender:config', () => {
          throw new Error('Unsafe sitemap prerender server')
        })
        const update = nitro.updateConfig.bind(nitro)
        nitro.updateConfig = async (config) => {
          if (config.routeRules)
            checkRules(config.routeRules)
          await update(config)
        }
        nitro.hooks.hook('build:before', () => {
          check(nitro.options.runtimeConfig)
          checkRules(nitro.options.routeRules)
        })
      })
    })
  },
})
