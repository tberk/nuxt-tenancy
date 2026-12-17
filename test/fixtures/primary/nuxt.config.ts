import { defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'
import qualify from './qualify'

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
  modules: [NuxtTenancy, [admission, { handler: './server/entry' }], swr, qualify],
  app: { baseURL: '/app/' },
  routeRules: {
    '/featured': { tenancy: 'tenant' },
    '/catalog': { cache: { maxAge: 60, swr: false } },
  },
  experimental: { payloadExtraction: true },
  compatibilityDate: 'latest',
  vite: { server: { allowedHosts: ['alias.test', 'unknown.test'] } },
  tenancy: {
    rootDomains: roots,
    tenants,
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/control', '/app/api/control'],
    cache: { varyByHost: false },
  },
})
