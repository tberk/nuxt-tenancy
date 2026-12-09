import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  // The tenant prefix is the outer segment and the locale the inner one,
  // whatever the order of the modules: /acme/de/about.
  modules: [
    '@nuxtjs/i18n',
    NuxtTenancy,
  ],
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
    resolvers: ['path'],
    tenants: ['acme', 'globex', 'de'],
  },
})
