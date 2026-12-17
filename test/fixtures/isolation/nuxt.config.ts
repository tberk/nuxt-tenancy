import NuxtTenancy from '../../../src/module'
import admission from './admission'

const cache = { maxAge: 2, swr: false, varies: ['Accept-Language', 'accept'] }

export default defineNuxtConfig({
  modules: [NuxtTenancy, [admission, { handler: './server/partition' }]],
  app: { baseURL: '/app/' },
  routeRules: {
    '/cached': { cache },
    '/api/cached': { cache, headers: { Vary: 'Origin' } },
  },
  experimental: { payloadExtraction: true },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    reservedSubdomains: ['admin'],
    trustForwardedHost: true,
    trustForwardedProto: true,
    ignorePaths: ['/api/control', '/app/api/control'],
    // Replace the 0.6 header projection for this experiment.
    cache: { varyByHost: false },
  },
})
