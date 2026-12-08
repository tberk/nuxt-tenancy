import { tenants } from './tenants'

export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  devtools: { enabled: true },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: tenants.map(tenant => tenant.id),
    ignorePaths: ['/healthz'],
  },
})
