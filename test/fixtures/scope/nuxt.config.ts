import { timed } from '../../cache-rule'
import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/dashboard/**': { tenancy: 'tenant' },
    '/pricing': { tenancy: 'apex' },
    // The payload of a cached page is served below the page's path, which
    // this rule does not match.
    '/reports': { tenancy: 'tenant', ...timed(60) },
    '/api/tenant/**': { tenancy: 'tenant' },
    // Opens one route below a pattern that has a scope.
    '/api/tenant/open': { tenancy: 'any' },
    '/api/apex/**': { tenancy: 'apex' },
    // Pages that set their scope with definePageMeta, rendered without the
    // server and from the cache.
    '/spa': { ssr: false },
    '/cached': timed(60),
    '/static-open': { prerender: true },
    // Rules on page paths, which the route middleware checks in the browser.
    '/dashboard/public': { tenancy: 'any' },
    // Pages below this pattern set a scope of their own with definePageMeta.
    '/zone/**': { tenancy: 'tenant' },
    // The app's own route middleware stays next to the scope.
    '/guarded': { tenancy: 'tenant', appMiddleware: 'mark' },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/healthz', '/ignored'],
  },
})
