import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy],
  app: { baseURL: '/app/' },
  routeRules: {
    '/cached': { swr: 60 },
    '/scoped': { tenancy: 'tenant', swr: 60 },
    '/api/apex': { tenancy: 'apex', headers: { 'cache-control': 'public, max-age=60' } },
    '/api/cached': { cache: { maxAge: 60 } },
    '/api/scoped': { tenancy: 'tenant', cache: { maxAge: 60 } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/control'],
  },
})
