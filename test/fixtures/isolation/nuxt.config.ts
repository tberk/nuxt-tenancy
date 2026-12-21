import { defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'

const varies = ['Accept-Language', 'accept']
const cache = { maxAge: 2, varies }

// Numeric SWR is supported on Nitro v2 only.
const stale = defineNuxtModule({
  setup(_, nuxt) {
    if (getNitroVersion(nuxt) !== 2)
      return
    for (const path of ['/stale', '/api/stale'])
      nuxt.options.routeRules[path] = { swr: 2, cache: { varies } }
  },
})

export default defineNuxtConfig({
  modules: [NuxtTenancy, admission, stale],
  app: { baseURL: '/app/' },
  routeRules: {
    '/cached': { cache },
    '/api/cached': { cache, headers: { Vary: 'Origin' } },
    // One rule for a page, its payload and a server route. Only part of the
    // subtree declares the theme variant.
    '/zone/**': { cache: { ...cache, swr: false } },
    '/zone/api': { headers: { Vary: 'X-Theme' } },
    '/zone/pricing-api': { cache: { maxAge: 2, swr: false, varies: ['X-Currency'] }, headers: { Vary: 'X-Region' } },
    '/zone/account/**': { cache: false, headers: { Vary: 'Cookie' } },
    '/zone/auth': { swr: false, headers: { Vary: 'Authorization' } },
    // Tenant-independent, yet still behind a cached handler.
    '/api/control/shared': { cache },
  },
  experimental: { payloadExtraction: true },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    reservedSubdomains: ['admin'],
    trustForwardedHost: true,
    trustForwardedProto: true,
    ignorePaths: ['/api/control'],
  },
})
