import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy, '@nuxtjs/sitemap'],
  plugins: ['../rendering/plugins/observe.client'],
  app: { baseURL: '/app/' },
  site: { name: 'Directory', url: 'https://directory.test' },
  routeRules: {
    '/spa': { ssr: false },
    '/api/**': { ssr: false },
    '/robots.txt': { ssr: false },
  },
  compatibilityDate: 'latest',
  sitemap: { cacheMaxAgeSeconds: false, excludeAppSources: true, urls: ['/hello'] },
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'].map(id => ({
      id,
      site: { name: id + '-site', url: 'https://' + id + '.test' },
    })),
    ignorePaths: ['/excluded'],
    trustForwardedHost: true,
  },
})
