import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/api/cached': { cache: { maxAge: 60, swr: false } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost', 'eu.localhost'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/ignored'],
    // These static addresses never reach server/tenancy.ts.
    tenants: ['acme', { id: 'Fixed', addresses: [{ domain: 'fixed.test' }, { domain: 'brand.eu.localhost' }] }],
  },
})
