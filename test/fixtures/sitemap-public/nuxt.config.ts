import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy, '@nuxtjs/sitemap'],
  site: { url: 'https://directory.test' },
  routeRules: { '/public-info': { prerender: true } },
  compatibilityDate: 'latest',
  sitemap: { cacheMaxAgeSeconds: false },
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
    unknownHost: 'continue',
  },
})
