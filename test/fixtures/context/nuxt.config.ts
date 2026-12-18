import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/prerendered': { prerender: true },
    '/spa': { ssr: false },
    '/api/apex-only': { tenancy: 'apex' },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost', 'example.com'],
    reservedSubdomains: ['app'],
    ignorePaths: ['/api/ignored'],
    unknownHost: 'continue',
    trustForwardedProto: true,
  },
})
