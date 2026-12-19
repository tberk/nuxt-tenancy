import { readFileSync } from 'node:fs'
import { useNuxt } from '@nuxt/kit'
import NuxtTenancy from '../../../src/module'
import admission from './admission'

const { first, mode, scenario } = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'))
const inline = ['inline', 'masked'].includes(scenario) ? 45 : scenario === 'zero' ? 0 : false
const single = mode === 'single'
const localized = mode === 'multi' || scenario === 'i18n' || scenario === 'domains'
const sitemap = single ? '@nuxtjs/sitemap' : ['@nuxtjs/sitemap', scenario === 'layer' ? {} : { cacheMaxAgeSeconds: inline }]

export default defineNuxtConfig({
  extends: ['./layer'],
  modules: [
    ...first ? [sitemap] : [],
    NuxtTenancy,
    ...localized ? ['@nuxtjs/i18n'] : [],
    ...first ? [] : [sitemap],
    admission,
  ],
  app: { baseURL: '/app/' },
  site: { name: 'Directory', url: '', env: 'production' },
  routeRules: {
    '/api/cached': { cache: { maxAge: 60, swr: false } },
    '/sitemap.xml': single ? { tenancy: 'tenant' } : {},
    '/sitemap_index.xml': { tenancy: 'tenant' },
    '/__sitemap__/**': { tenancy: 'tenant' },
  },
  compatibilityDate: 'latest',
  hooks: {
    'modules:done'() {
      const nuxt = useNuxt()
      // A late runtime edit must never attest to the source cache.
      if (scenario === 'version' || scenario === 'site-version') {
        const name = scenario === 'version' ? '@nuxtjs/sitemap' : 'nuxt-site-config'
        nuxt.options._installedModules.find(m => m.meta.name === name)!.meta.version = '0.0.0'
      }
      if (scenario === 'masked')
        nuxt.options.runtimeConfig.sitemap = { cacheMaxAgeSeconds: nuxt.options.dev ? 0 : false }
      if (scenario === 'missing')
        delete nuxt.options.runtimeConfig.sitemap
      if (scenario === 'update')
        nuxt.hook('nitro:init', nitro => nitro.updateConfig({ routeRules: { '/__sitemap__/catalog-1.xml': { cache: { maxAge: 20, swr: false } } } }))
      if (scenario === 'nitro')
        nuxt.hook('nitro:config', (config) => {
          config.runtimeConfig.sitemap = { cacheMaxAgeSeconds: 30 }
        })
      if (scenario === 'debug' || scenario === 'extra')
        nuxt.hook('nitro:config', (config) => {
          config.runtimeConfig.sitemap[scenario] = true
        })
      if (scenario === 'unverified')
        nuxt.hook('nitro:config', (config) => {
          delete config.virtual?.['#sitemap-virtual/static-config.mjs']
        })
      if (scenario === 'late')
        nuxt.options.runtimeConfig.sitemap = { cacheMaxAgeSeconds: 30 }
    },
  },
  i18n: {
    locales: scenario === 'domains'
      ? [{ code: 'catalog', domain: 'other.test' }]
      : [{ code: 'en' }, { code: 'de' }],
    differentDomains: scenario === 'domains',
    defaultLocale: scenario === 'domains' ? 'catalog' : 'en',
    strategy: 'prefix',
    detectBrowserLanguage: false,
  },
  sitemap: {
    ...mode === 'multi' && { autoI18n: false },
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
  },
})
