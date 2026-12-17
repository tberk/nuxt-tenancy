import NuxtTenancy from '../../../src/module'

const target = process.env.SCOPED_TARGET

export default defineNuxtConfig({
  modules: [NuxtTenancy],
  routeRules: {
    '/dashboard/**': { tenancy: 'tenant' },
    '/dashboard/open': { tenancy: 'any', prerender: true },
    '/about': { prerender: true },
    '/dynamic': { ssr: false },
  },
  compatibilityDate: 'latest',
  nitro: { prerender: { routes: target ? [target] : [] } },
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
  },
})
