import NuxtTenancy from '../../../src/module'

const target = process.env.SCOPED_TARGET

export default defineNuxtConfig({
  modules: [NuxtTenancy],
  routeRules: {
    '/dashboard/**': { tenancy: 'tenant' },
    '/dashboard/open': { tenancy: 'any', prerender: true },
    '/about': { prerender: true },
    '/café': { tenancy: 'any' },
    '/dynamic': { ssr: false },
  },
  compatibilityDate: 'latest',
  nitro: {
    prerender: {
      failOnError: false,
      routes: target === 'late' ? [] : target ? [target] : ['/café', '/forbidden', '/broken'],
    },
  },
  hooks: {
    'prerender:routes': ({ routes }) => {
      if (target === 'late')
        routes.add('/dashboard/static')
    },
  },
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
  },
})
