import { defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'
import qualify from './qualify'

const roots = ['localhost', 'example.test']
const tenants = [
  { id: 'north', addresses: [{ subdomain: 'north' }, { subdomain: 'old' }, { domain: 'outside.test' }] },
  { id: 'south', addresses: [{ domain: 'south.test' }, { domain: 'legacy.localhost' }, { domain: 'brand.example.test' }] },
]
// Feed the ordered static fixture through 0.6's exact-host resolver.
const hosts = Object.fromEntries(tenants.flatMap(({ id, addresses }) =>
  addresses.flatMap(address => 'domain' in address
    ? [[address.domain, id]]
    : roots.map(root => [address.subdomain + '.' + root, id]))))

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
    customDomains: hosts,
    resolvers: ['customDomain', 'lookup'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/control', '/app/api/control'],
    cache: { varyByHost: false },
  },
})
