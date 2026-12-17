import { addServerTemplate, defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'

const transport = defineNuxtModule({
  setup(_, nuxt) {
    const v2 = getNitroVersion(nuxt) === 2
    if (nuxt.options.dev && v2)
      nuxt.options.nitro.devStorage = { cache: { driver: 'memory' } }

    // Only the fresh context crosses the dispatch boundary. No parent event.
    addServerTemplate({
      filename: '#prototype/transport',
      getContents: () => v2
        ? `import { useNitroApp } from 'nitropack/runtime'
           export const send = (path, init, context) => useNitroApp().localFetch(path, { ...init, context })
           export const carrier = event => event['~app'].node.req.__unenv__`
        : `export { serverFetch as send } from 'nitro'
           export const carrier = event => event.context`,
    })
  },
})

export default defineNuxtConfig({
  modules: [NuxtTenancy, [admission, { handler: './server/nested' }], transport],
  app: { baseURL: '/app/' },
  routeRules: {
    '/api/tenant': { tenancy: 'tenant' },
    '/api/apex': { tenancy: 'apex' },
    '/api/cached': { tenancy: 'tenant', cache: { swr: false, maxAge: 60, varies: ['host'] } },
    '/api/early': { redirect: '/api/target' },
    '/api/proxy/**': { proxy: '/app/api/**' },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/control', '/api/skip'],
    trustForwardedHost: true,
    trustForwardedProto: true,
    cache: { varyByHost: false },
  },
})
