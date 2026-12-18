import { createResolver, defineNuxtModule } from '@nuxt/kit'

export default defineNuxtModule({
  setup(_, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    nuxt.hook('nitro:init', (nitro) => {
      nitro.hooks.hook('prerender:config', (config) => {
        config.handlers = [{ middleware: true, handler: resolve('./server/prerender') }, ...config.handlers ?? []]
        config.runtimeConfig = { ...config.runtimeConfig, setupLog: resolve('./setups.log') }
      })
    })
  },
})
