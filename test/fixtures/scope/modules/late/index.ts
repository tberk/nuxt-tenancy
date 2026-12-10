import { addServerHandler, createResolver, defineNuxtModule } from '@nuxt/kit'

// A module that is set up after Nuxt Tenancy and adds a server middleware of
// its own, as @nuxtjs/robots does for its `X-Robots-Tag` header.
export default defineNuxtModule({
  meta: { name: 'late' },
  setup() {
    const resolver = createResolver(import.meta.url)
    addServerHandler({ middleware: true, handler: resolver.resolve('./runtime/middleware') })
  },
})
