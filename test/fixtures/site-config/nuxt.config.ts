import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  // Listed after nuxt-tenancy on purpose: the order must not matter.
  modules: [
    NuxtTenancy,
    'nuxt-site-config',
  ],
  // The site config of the apex.
  site: {
    url: 'https://example.com',
    name: 'Example',
    description: 'The apex',
    // Like a preview deployment: nothing is indexable.
    env: 'staging',
  },
  routeRules: {
    '/cached': { swr: 60 },
    '/prerendered': { prerender: true },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    reservedSubdomains: ['admin'],
    tenants: [
      { id: 'acme', addresses: [{ subdomain: 'acme' }, { domain: 'acme.io' }], site: { url: 'https://acme.io', name: 'Acme', indexable: false, theme: 'red' } },
      { id: 'eager', site: { indexable: true } },
      'globex',
    ],
    resolvers: ['customDomain', 'subdomain', 'header', 'lookup', 'path'],
    unknownHost: 'continue',
  },
})
