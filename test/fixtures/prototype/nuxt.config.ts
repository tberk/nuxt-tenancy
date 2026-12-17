import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy],
  app: { baseURL: '/app/' },
  routeRules: {
    '/cached': { swr: 60 },
    '/scoped': { tenancy: 'tenant', swr: 60 },
    '/api/cached': { cache: { maxAge: 60 } },
    '/api/scoped': { tenancy: 'tenant', cache: { maxAge: 60 } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    // v2 checks the path below the base, v3 includes the base.
    ignorePaths: ['/api/control', '/app/api/control'],
  },
})
