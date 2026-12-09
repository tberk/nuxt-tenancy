import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/prerendered': { prerender: true },
    '/spa': { ssr: false },
    '/api/swr': { swr: 60 },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost', 'example.com'],
    reservedSubdomains: ['app'],
    redirectToPrimaryHost: true,
    ignorePaths: ['/api/ignored'],
    unknownHost: 'continue',
  },
})
