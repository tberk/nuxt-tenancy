import NuxtTenancy from '../../../src/module'

// The development override, run with `nuxt dev`: hosts that do not resolve on
// this machine.
export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
    'nuxt-site-config',
  ],
  site: {
    url: 'https://example.com',
    name: 'Example',
  },
  routeRules: {
    '/api/cached': { cache: { maxAge: 60, swr: false } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost', 'example.com'],
    tenants: [
      { id: 'acme', addresses: [{ subdomain: 'acme' }, { domain: 'acme.test' }], public: { name: 'Acme' } },
      // Its primary host is a custom domain, which does not resolve here.
      { id: 'globex', addresses: [{ domain: 'globex.test' }, { subdomain: 'globex' }], public: { name: 'Globex' }, site: { url: 'https://globex.test' } },
    ],
    ignorePaths: ['/api/ignored'],
  },
})
