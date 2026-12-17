import NuxtTenancy from '../../../src/module'

// The Tenancy tab of Nuxt DevTools v4, run with `nuxt dev`. The app has the
// shape of the playground: tenants on subdomains with public and server-only
// data, one that only the lookup resolver knows, a reserved subdomain, and
// pages scoped by route rules, by page meta and by both. It adds tenants in
// the path and on a custom domain, and every page is scoped to tenants by a '/**' rule, which the
// tab's URLs must pass.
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
    '/settings/help': { tenancy: 'any' },
    '/meta-only': { tenancy: 'any' },
  },
  compatibilityDate: 'latest',
  tenancy: {
    redirectToPrimaryHost: true,
    rootDomains: ['localhost'],
    tenants: [
      { id: 'acme', public: { name: 'Acme', color: '#e11d48' }, private: { plan: 'secret-plan' } },
      { id: 'globex', public: { name: 'Globex', color: '#2563eb' }, private: { plan: 'secret-plan' } },
    ],
    // A custom domain that does not resolve on this machine, which the
    // Tenants view opens through the development override.
    customDomains: { 'acme.test': 'acme' },
    resolvers: ['customDomain', 'subdomain', 'lookup', 'path'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/_lookups'],
  },
})
