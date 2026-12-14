import NuxtTenancy from '../../../src/module'

// Built by the test with the Nuxt CLI, to read what the build logs.
export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    // Prerendered with a scope from the page, from a rule, and with none.
    '/account': { prerender: true },
    '/dashboard/**': { tenancy: 'tenant' },
    '/dashboard/static': { prerender: true },
    '/dashboard/open': { tenancy: 'any', prerender: true },
    '/dashboard/both': { prerender: true },
    '/about': { prerender: true },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme'],
  },
})
