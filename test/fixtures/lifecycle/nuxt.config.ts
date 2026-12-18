import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy],
  app: { baseURL: '/app/' },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost', 'example.com'],
    tenants: [{ id: 'Fixed', addresses: [{ subdomain: 'fixed' }, { domain: 'alias.test' }] }],
    reservedSubdomains: ['admin'],
    unknownHost: 'continue',
    ignorePaths: ['/api/skip'],
  },
})
