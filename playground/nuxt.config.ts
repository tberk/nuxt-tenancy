import type { TenantDefinition } from 'nuxt-tenancy'
import { tenants } from './tenants'

// Billing plans stay on the server, including for the dashboard API.
const plans = { acme: 'pro', globex: 'free' } as const

export default defineNuxtConfig({
  modules: ['nuxt-tenancy', 'nuxt-site-config'],
  devtools: { enabled: true },
  site: { name: 'Tenancy playground' },
  // These rules run before server middleware and route caches. Dashboard
  // and Pricing use definePageMeta so visitors see the Nuxt error page.
  routeRules: {
    '/api/plan': { tenancy: 'tenant' },
    '/api/dashboard': { tenancy: 'tenant' },
    '/settings/**': { tenancy: 'tenant' },
    // Open this page and its JSON payload on every admitted host.
    '/settings/help': { tenancy: 'any', cache: false },
  },
  compatibilityDate: 'latest',
  nitro: {
    typescript: {
      // The module's stub build links dist/runtime to src/runtime. Checking
      // the same files under both paths would give two copies of its types.
      tsConfig: { exclude: ['../../dist/runtime'] },
    },
  },
  tenancy: {
    rootDomains: ['localhost'],
    // Typed as a definition, so the data is checked against
    // shared/types/tenancy.d.ts like a literal in the list would be.
    tenants: tenants.map(({ id, name, color }): TenantDefinition => ({
      id,
      // Both acme.localhost and shop.localhost serve Acme.
      addresses: id === 'acme' ? [{ subdomain: 'acme' }, { subdomain: 'shop' }] : undefined,
      public: { name, color },
      // Shop shares Acme’s canonical origin. See server/middleware/primary.ts for redirects.
      site: { name },
      private: { plan: plans[id] },
    })),
    // Never a tenant: admin.localhost gets unscoped routes and explicit any resets.
    reservedSubdomains: ['admin'],
    ignorePaths: ['/healthz'],
  },
})
