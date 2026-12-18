import NuxtTenancy from '../../../src/module'
import admission from './admission'
import rendering from './rendering'

const generate = process.env.RENDER_PROBE === 'generate'

export default defineNuxtConfig({
  modules: [NuxtTenancy, [admission, { handler: './server/rendering' }], rendering],
  app: { baseURL: '/app/' },
  routeRules: {
    '/account/**': { tenancy: 'apex' },
    '/account/billing': { tenancy: 'any' },
    '/account/report': { tenancy: 'any', cache: { maxAge: 60, swr: false, varies: ['host'] } },
    '/account/added': { tenancy: 'any' },
    '/account/open': { tenancy: 'any' },
    '/account/spa': { tenancy: 'any', ssr: false },
    '/app/repeated': { tenancy: 'tenant', ssr: false },
    '/only': { tenancy: 'tenant', ssr: false },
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
    reservedSubdomains: ['admin'],
  },
})
