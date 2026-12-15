import NuxtTenancy from '../../../src/module'

// The Tenancy tab of Nuxt DevTools v4, run with `nuxt dev`: tenants on
// subdomains and in the path, and every page scoped to tenants by a '/**'
// rule, which the tab's URLs must pass.
export default defineNuxtConfig({
  // Nuxt adds DevTools after the modules of the app, unless the app lists it.
  // The suite of that order sets the variable, to have DevTools set up first.
  modules: process.env.NUXT_TENANCY_TEST_DEVTOOLS_FIRST ? ['@nuxt/devtools', NuxtTenancy] : [NuxtTenancy],
  // The authorization code is printed to the terminal, which a test cannot read.
  devtools: { enabled: true, disableAuthorization: true },
  routeRules: {
    '/**': { tenancy: 'tenant' },
    '/': { tenancy: 'any' },
    '/pricing': { tenancy: 'apex' },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: [
      { id: 'acme', public: { name: 'Acme' }, plan: 'secret-plan' },
      { id: 'globex', public: { name: 'Globex' } },
    ],
    resolvers: ['subdomain', 'path'],
  },
})
