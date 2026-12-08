import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/spa': { ssr: false },
    '/prerendered': { prerender: true },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: [
      { id: 'acme', public: { name: 'Acme Corp' }, secret: 'acme-server-only-secret' },
      'globex',
    ],
    ignorePaths: ['/healthz'],
  },
})
