import { timed } from '../../../cache-rule'

export default defineNuxtConfig({
  routeRules: {
    '/zone/**': { tenancy: 'tenant', ...timed(71), appMiddleware: 'mark' },
    '/zone/open': { tenancy: 'apex' },
    '/exact': { cache: { varies: ['accept-language'] } },
  },
})
