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
    rootDomains: ['localhost', 'eu.localhost'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/ignored'],
    // `lookup` is added after these, because the app has a server/tenancy.ts.
    tenants: ['acme', { id: 'Fixed', addresses: [{ domain: 'fixed.test' }, { domain: 'brand.eu.localhost' }] }],
  },
})
