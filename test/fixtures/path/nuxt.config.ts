import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/spa': { ssr: false },
    '/cached': { swr: 60 },
    '/api/cached': { cache: { maxAge: 60 } },
    '/old': { redirect: '/about' },
    '/prerendered': { prerender: true },
  },
  compatibilityDate: 'latest',
  tenancy: {
    trustForwardedProto: true,
    rootDomains: ['localhost', 'example.com'],
    resolvers: ['subdomain', 'path'],
    tenants: [
      { id: 'acme', public: { name: 'Acme Corp' }, private: { secret: 'acme-server-only-secret' } },
      'globex',
    ],
    ignorePaths: ['/healthz'],
  },
})
