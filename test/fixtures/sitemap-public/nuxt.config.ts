import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy, '@nuxtjs/sitemap'],
  site: { url: 'https://directory.test' },
  routeRules: {
    '/**': { tenancy: 'tenant' },
    '/public-info': { tenancy: 'any', prerender: true },
    '/sitemap.xml': { tenancy: 'any' },
  },
  compatibilityDate: 'latest',
  sitemap: { cacheMaxAgeSeconds: false },
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
    unknownHost: 'continue',
  },
})
