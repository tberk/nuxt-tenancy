export default defineNuxtConfig({
  routeRules: {
    '/zone/**': { tenancy: 'tenant', swr: 71, appMiddleware: 'mark' },
    '/zone/open': { tenancy: 'apex' },
    '/exact': { cache: { varies: ['accept-language'] } },
  },
})
