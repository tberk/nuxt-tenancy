import { randomUUID } from 'node:crypto'
import { defineNuxtModule, getNitroVersion } from '@nuxt/kit'

export default defineNuxtModule({
  setup(_, nuxt) {
    nuxt.hook('nitro:init', (nitro) => {
      nitro.options.runtimeConfig.instance = { id: randomUUID(), major: getNitroVersion(nuxt) }
    })
  },
})
