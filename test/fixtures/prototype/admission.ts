import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { addServerPlugin, addServerTemplate, createResolver, defineNuxtModule, getNitroVersion } from '@nuxt/kit'

// The qualification suites replace the 0.6 policy. Exercise the module's
// real scannedHandlers ordering, including when Nitro replaces the list.
export default defineNuxtModule({
  defaults: { handler: './server/admission' },
  setup({ handler }, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    nuxt.hook('modules:done', () => {
      nuxt.hook('nitro:init', (nitro) => {
        // A rescan may replace the worker, but must keep this Nitro instance.
        nitro.options.runtimeConfig.prototypeInstance = { id: randomUUID(), major: getNitroVersion(nuxt) }
        const first = nitro.scannedHandlers[0]
        if (!first?.middleware || first.handler !== resolve('../../../src/runtime/server/middleware'))
          throw new Error('Expected tenancy first in scannedHandlers')
        first.handler = resolve(handler)
      })
    })

    addServerTemplate({
      filename: '#prototype/cache',
      getContents() {
        if (getNitroVersion(nuxt) === 2)
          return 'export { useStorage as cacheStorage } from "nitropack/runtime"'
        // Nitro v3's route rules use ocache. Only its internal module
        // exposes the storage instance used by the built-in handler.
        const entry = createRequire(import.meta.url).resolve('nitro/cache')
        const internal = join(dirname(entry), 'internal/cache.mjs')
        return `export { cacheStorage } from ${JSON.stringify(internal)}`
      },
    })
    addServerPlugin(resolve('./server/observe-cache'))
  },
})
