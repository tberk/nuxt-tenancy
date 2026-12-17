import { createResolver, defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import type { NuxtPage } from '@nuxt/schema'

// This fixture has literal page paths only. Carry the merged page scope
// into the prerender server even for shells that never enter Vue.
function collect(pages: NuxtPage[], scopes: Record<string, unknown>, parent = '') {
  for (const page of pages) {
    const path = page.path.startsWith('/') ? page.path : parent + '/' + page.path
    scopes[path] = page.meta?.tenancy ?? scopes[parent] ?? 'any'
    collect(page.children ?? [], scopes, path)
  }
}

export default defineNuxtModule({
  setup(_, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    nuxt.hook('app:resolve', (app) => {
      const plugin = app.plugins.find(p => p.src === resolve('../../../src/runtime/app/plugin.ts'))
      if (!plugin)
        throw new Error('Missing tenancy app plugin')
      plugin.src = resolve('./guard')
      app.middleware = app.middleware.filter(m => m.name !== 'nuxt-tenancy-scope')
    })

    let scopes: Record<string, unknown>
    nuxt.hook('pages:resolved', (pages) => {
      scopes = {}
      collect(pages, scopes)
    })
    if (nuxt.options.dev && getNitroVersion(nuxt) === 2) {
      nuxt.hook('nitro:config', (config) => {
        config.devStorage ||= {}
        config.devStorage.cache = { driver: 'memory' }
      })
    }
    nuxt.hook('nitro:init', (nitro) => {
      nitro.options.prerender.failOnError = true
      // The prerenderer has its own handlers. It does not inherit the
      // admission fixture's scannedHandlers override or always enter Vue.
      nitro.hooks.hook('prerender:config', (config) => {
        config.handlers = [{ middleware: true, handler: resolve('./server/prerender') }, ...config.handlers ?? []]
        config.runtimeConfig = { ...config.runtimeConfig, pageScopes: scopes, setupLog: resolve('./setups.log') }
      })
    })
  },
})
