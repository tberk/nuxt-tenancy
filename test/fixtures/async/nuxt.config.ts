import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/api/cached': { cache: { maxAge: 60 } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    // `lookup` is added after these, because the app has a server/tenancy.ts.
    tenants: ['acme'],
  },
})
