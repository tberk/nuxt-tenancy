import { tenants } from './tenants'

// Server-only tenant data: everything outside `public` stays on the server.
const plans = { acme: 'pro', globex: 'free' } as const

export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  devtools: { enabled: true },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: tenants.map(({ id, name }) => ({ id, public: { name }, plan: plans[id] })),
    ignorePaths: ['/healthz'],
  },
})
