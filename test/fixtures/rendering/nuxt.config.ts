import NuxtTenancy from '../../../src/module'
import admission from './admission'
import rendering from './rendering'

const generate = process.env.RENDER_PROBE === 'generate'

export default defineNuxtConfig({
  modules: [NuxtTenancy, 'nuxt-site-config', admission, rendering],
  app: { baseURL: '/app/' },
  site: { name: 'Directory', url: 'https://directory.test' },
  routeRules: {
    '/__tenancy': { cache: { maxAge: 60, swr: false }, headers: { 'cache-control': 'public, max-age=60' } },
    '/account/**': { tenancy: 'apex' },
    '/account/billing': { tenancy: 'any' },
    '/account/report': { tenancy: 'any', cache: { maxAge: 60, swr: false, varies: ['host'] } },
    '/account/added': { tenancy: 'any' },
    '/account/open': { tenancy: 'any' },
    '/account/spa': { tenancy: 'any', ssr: false },
    '/app/repeated': { tenancy: 'tenant', ssr: false },
    '/only': { tenancy: 'tenant', ssr: false },
    '/api/rescan': { ssr: false },
    '/shared': { prerender: true },
  },
  experimental: { payloadExtraction: true },
  compatibilityDate: 'latest',
  nitro: {
    prerender: {
      failOnError: false,
      ignoreStatusCodes: [403],
      crawlLinks: generate || process.env.RENDER_PROBE === 'crawl',
      routes: generate ? ['/account/billing', '/only/_payload.json', '/account/spa/_payload.json'] : [],
    },
  },
  tenancy: {
    rootDomains: ['localhost'],
    ignorePaths: ['/api/control', '/excluded'],
    reservedSubdomains: ['admin'],
  },
})
