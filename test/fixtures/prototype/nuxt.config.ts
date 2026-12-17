import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy],
  app: { baseURL: '/app/' },
  routeRules: {
    '/api/cached': { cache: { maxAge: 60 } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    // v2 checks the path below the base, v3 includes the base.
    ignorePaths: ['/api/control', '/app/api/control'],
  },
})
