import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  app: { baseURL: '/app/' },
  routeRules: {
    '/app/owner': { tenancy: 'tenant' },
    '/spa': { ssr: false },
    '/cached': { cache: { maxAge: 60, swr: false } },
    '/api/cached': { cache: { maxAge: 60, swr: false } },
    '/prerendered': { prerender: true },
  },
  compatibilityDate: 'latest',
  tenancy: {
    trustForwardedProto: true,
    rootDomains: ['localhost', 'example.com'],
    tenants: [
      { id: 'acme', public: { name: 'Acme Corp' }, private: { secret: 'acme-server-only-secret' } },
      'globex',
    ],
  },
})
