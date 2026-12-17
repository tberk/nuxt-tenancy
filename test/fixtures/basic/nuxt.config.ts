import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/spa': { ssr: false },
    '/spa-required': { ssr: false },
    '/prerendered': { prerender: true },
    '/themed-prerendered': { prerender: true },
    '/cached': { swr: 60 },
    '/cached-tenant-only': { swr: 60 },
    '/api/cached': { cache: { maxAge: 60 } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: [
      { id: 'acme', public: { name: 'Acme Corp', color: '#e11d48' }, private: { secret: 'acme-server-only-secret' } },
      'globex',
    ],
    ignorePaths: ['/healthz'],
  },
})
