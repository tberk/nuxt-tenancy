import NuxtTenancy from '../../../src/module'
import qualify from './qualify'

export default defineNuxtConfig({
  extends: ['./layer'],
  modules: [NuxtTenancy, qualify, function lateModule(_, nuxt) {
    nuxt.hook('nitro:config', (config) => {
      config.routeRules!['/zone/module'] = { tenancy: 'apex', swr: 43, appMiddleware: ['mark'] }
    })
  }],
  app: { baseURL: '/app/' },
  routeRules: {
    '/zone/open': { tenancy: 'any', cache: false, appMiddleware: { mark: false } },
    '/inline-cache': { tenancy: 'tenant', appMiddleware: 'mark' },
    '/exact': { tenancy: 'tenant', swr: 37, appMiddleware: 'mark' },
  },
  experimental: { inlineRouteRules: true, payloadExtraction: true },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
    // The probe applies variation to both initial and late rules.
    cache: { varyByHost: false },
  },
})
