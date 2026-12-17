import { createResolver, defineNuxtModule } from '@nuxt/kit'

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

    nuxt.hook('nitro:init', (nitro) => {
      nitro.hooks.hook('prerender:config', (config) => {
        config.handlers = [{ middleware: true, handler: resolve('./server/prerender') }, ...config.handlers ?? []]
        config.runtimeConfig = { ...config.runtimeConfig, setupLog: resolve('./setups.log') }
      })
    })
  },
})
