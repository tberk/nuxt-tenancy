import { createError, defineNuxtRouteMiddleware } from '#app'
import { isInScope, isTenancyScope } from '../shared/scope'
import { useTenancyState } from './state'

/**
 * Answers a page outside its scope with a 404: a page that sets
 * `definePageMeta({ tenancy: 'tenant' })` on the apex, or an `'apex'` page on
 * a tenant. A child page's value overrides its parent's, as Vue Router merges
 * the `meta` of the matched routes.
 *
 * It runs on a server render and on every navigation in the browser, so both
 * decide the same way. The error is the one Nuxt has for a page that does not
 * exist, so the two cannot be told apart. In the browser it is fatal: Nuxt
 * then shows the error page at the new URL, where a plain error would cancel
 * the navigation and leave the visitor on the old page.
 */
export default defineNuxtRouteMiddleware((to) => {
  const scope = to.meta.tenancy
  if (scope === undefined || scope === null)
    return

  if (import.meta.dev && !isTenancyScope(scope))
    console.warn(`[nuxt-tenancy] The page meta "tenancy" of "${to.path}" must be one of "tenant", "apex", "any". Got ${JSON.stringify(scope)}, so the page is served to no host.`)

  // Without a resolution there is nothing to check the scope against: on
  // ignored paths, while prerendering, and in the browser on a prerendered
  // page until the tenant has arrived.
  const tenancy = useTenancyState().value?.tenancy
  if (!tenancy || isInScope(scope, tenancy))
    return

  return createError({
    fatal: import.meta.client,
    status: 404,
    statusText: `Page Not Found: ${to.fullPath}`,
    data: { path: to.fullPath },
  })
})
