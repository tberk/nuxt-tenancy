import NuxtTenancy from '../../../src/module'
import qualify from './qualify'

export default defineNuxtConfig({
  extends: ['./layer'],
  modules: [NuxtTenancy, qualify, function lateModule(_, nuxt) {
    nuxt.hook('nitro:config', (config) => {
      config.routeRules!['/zone/module'] = { tenancy: 'apex', swr: 43, appMiddleware: ['mark'] }
    })
    nuxt.hook('nitro:init', async (nitro) => {
      await nitro.updateConfig({
        routeRules: {
          ...nitro.options.routeRules,
          '/zone/updated': { tenancy: 'any', swr: 19, appMiddleware: { mark: false } },
        },
      })
    })
  }],
  app: { baseURL: '/app/' },
  routeRules: {
    '/zone/named': { appMiddleware: ['mark'], swr: 31 },
    '/zone/open': { tenancy: 'any', cache: false, appMiddleware: { mark: false } },
    '/inline-cache': { tenancy: 'tenant', appMiddleware: 'mark' },
    '/exact': { tenancy: 'tenant', swr: 37, appMiddleware: 'mark' },
  },
  experimental: { inlineRouteRules: true, payloadExtraction: true },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
  },
})
