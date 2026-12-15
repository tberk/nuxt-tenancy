import { defineNuxtRouteMiddleware } from '#app'
import { reportRouteScopes } from './devtools-scopes'
import { getScopeError } from './scope'

/**
 * Answers a route outside its scope with a 404: a page that sets
 * `definePageMeta({ tenancy: 'tenant' })` or has a `tenancy: 'tenant'` route
 * rule on the apex, or an `'apex'` one on a tenant.
 *
 * It runs on a server render and on every navigation in the browser, so both
 * decide the same way, and as a global middleware it runs before the app's
 * own, which then only see routes that are served to the host.
 */
export default defineNuxtRouteMiddleware((to) => {
  // For the Requests view of the DevTools tab. Left out of a production build.
  if (import.meta.dev && import.meta.server)
    reportRouteScopes(to)
  return getScopeError(to)
})
