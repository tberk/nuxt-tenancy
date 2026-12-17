import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    '@nuxtjs/i18n',
    NuxtTenancy,
  ],
  app: { baseURL: '/app/' },
  compatibilityDate: 'latest',
  i18n: {
    locales: [{ code: 'en', language: 'en-US' }, { code: 'de', language: 'de-DE' }],
    defaultLocale: 'en',
    strategy: 'prefix',
    detectBrowserLanguage: { useCookie: true, redirectOn: 'root' },
    vueI18n: './i18n.config.ts',
  },
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex', 'de'],
  },
})
