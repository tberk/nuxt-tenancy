import { readFileSync } from 'node:fs'
import { useNuxt } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'
import transport from './transport'
import qualify from './qualify'

const { first, mode, scenario } = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'))
const inline = ['inline', 'masked'].includes(scenario) ? 45 : scenario === 'zero' ? 0 : false
const single = mode === 'single'
const sitemap = single ? '@nuxtjs/sitemap' : ['@nuxtjs/sitemap', scenario === 'layer' ? {} : { cacheMaxAgeSeconds: inline }]

export default defineNuxtConfig({
  extends: ['./layer'],
  modules: [
    ...first ? [sitemap, NuxtTenancy, qualify] : [NuxtTenancy, qualify, sitemap],
    [admission, { handler: './server/guard' }], transport,
  ],
  app: { baseURL: '/app/' },
  site: { name: 'Directory', url: '', env: 'production' },
  compatibilityDate: 'latest',
  hooks: {
    'modules:done'() {
      const nuxt = useNuxt()
      // A late runtime edit must never attest to the source cache.
      if (scenario === 'masked')
        nuxt.options.runtimeConfig.sitemap = { cacheMaxAgeSeconds: nuxt.options.dev ? 0 : false }
      if (scenario === 'missing')
        delete nuxt.options.runtimeConfig.sitemap
      if (scenario === 'unverified')
        nuxt.hook('nitro:config', (config) => {
          delete config.virtual?.['#sitemap-virtual/static-config.mjs']
        })
      if (scenario === 'late')
        nuxt.options.runtimeConfig.sitemap = { cacheMaxAgeSeconds: 30 }
    },
  },
  sitemap: {
    ...(single || scenario === 'inline') && { cacheMaxAgeSeconds: false },
    excludeAppSources: true,
    ...!single && { sitemaps: { catalog: { chunks: 1 } } },
  },
  tenancy: {
    rootDomains: ['localhost'],
    ignorePaths: ['/api/control'],
    trustForwardedHost: mode === 'multi',
    trustForwardedProto: mode === 'multi',
    siteConfig: mode !== 'off',
    // Keep the 0.6 virtual module rewrite out of this experiment.
    cache: { varyByHost: false },
  },
})
