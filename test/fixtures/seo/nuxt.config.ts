import { createResolver, defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'
import qualify from './qualify'
import transport from './transport'
import { first, mode } from './settings'

const trust = mode === 'forwarded'
const configured = mode !== 'forwarded'

const isolate = defineNuxtModule({
  setup(_, nuxt) {
    if (getNitroVersion(nuxt) !== 3)
      return
    const { resolve } = createResolver(import.meta.url)
    nuxt.hook('nitro:config', (config) => {
      // Site Config prepends its own plugin during module setup.
      config.plugins = [resolve('./server/isolate'), ...config.plugins ?? []]
    })
  },
})

export default defineNuxtConfig({
  modules: [
    ...first ? ['nuxt-site-config', NuxtTenancy] : [NuxtTenancy, 'nuxt-site-config'],
    [admission, { handler: './server/entry' }], transport, qualify, isolate,
  ],
  app: { baseURL: '/app/' },
  site: {
    url: configured ? 'https://directory.test' : '',
    name: 'Build',
    description: 'Public directory',
    env: configured ? 'staging' : 'production',
  },
  runtimeConfig: { site: { name: 'Directory' } },
  routeRules: {
    '/cached': { cache: { maxAge: 120, swr: false } },
    '/spa': { ssr: false },
    '/shared': { prerender: configured },
  },
  experimental: { payloadExtraction: true },
  compatibilityDate: 'latest',
  vite: { server: { allowedHosts: ['outside.test'] } },
  tenancy: {
    rootDomains: ['localhost', 'example.test'],
    reservedSubdomains: ['admin'],
    trustForwardedHost: trust,
    trustForwardedProto: trust,
    ignorePaths: ['/api/control', '/api/skip'],
    cache: { varyByHost: false },
    ...mode === 'off' && { siteConfig: false },
  },
})
