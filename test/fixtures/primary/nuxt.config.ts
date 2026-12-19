import { defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'

const roots = ['localhost', 'example.test']
const tenants = [
  { id: 'north', addresses: [{ subdomain: 'north' }, { subdomain: 'old' }, { domain: 'outside.test' }] },
  { id: 'south', addresses: [{ domain: 'south.test' }, { domain: 'legacy.localhost' }, { domain: 'brand.example.test' }] },
] as const

const swr = defineNuxtModule({
  setup(_, nuxt) {
    if (getNitroVersion(nuxt) === 2)
      nuxt.options.routeRules['/featured'] = { tenancy: 'tenant', swr: 60 }
  },
})

export default defineNuxtConfig({
  modules: [NuxtTenancy, admission, swr],
  app: { baseURL: '/app/' },
  routeRules: {
    '/featured': { tenancy: 'tenant' },
    '/catalog': { cache: { maxAge: 60, swr: false } },
    '/offers': { cache: { maxAge: 60, swr: false }, headers: { 'cache-control': 'public, max-age=60' } },
    '/api/verify': { headers: { 'cache-control': 'public, max-age=60' } },
  },
  experimental: { payloadExtraction: true },
  compatibilityDate: 'latest',
  vite: { server: { allowedHosts: ['alias.test', 'unknown.test'] } },
  tenancy: {
    rootDomains: roots,
    trustForwardedHost: true,
    trustForwardedProto: true,
    tenants,
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/control'],
  },
})
