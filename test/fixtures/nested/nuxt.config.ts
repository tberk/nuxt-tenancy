import NuxtTenancy from '../../../src/module'
import admission from './admission'
import transport from './transport'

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
