import { createError, getRouteRules } from '#app'
import type { NuxtError } from '#app'
import type { RouteLocationNormalized } from 'vue-router'
import { getRuleScope, isInScope, isTenancyScope } from '../shared/scope'
import { useTenancyState } from './state'

/**
 * The 404 of a route that is not served to the current host, or `undefined`
 * when the route is in scope. A route has up to two scopes, and the host must
 * be inside both:
 *
 * - the one its page sets with `definePageMeta({ tenancy })`, where a child
 *   page's value overrides its parent's, as Vue Router merges `meta`;
 * - the one the `tenancy` route rules of its path give it, which the build
 *   wrote into the `appMiddleware` rule.
 *
 * The error is worded like the one Nuxt has for a URL that no page matches,
 * so the two cannot be told apart. In the browser it is fatal: Nuxt then shows the error
 * page at the new URL, where a plain error would cancel the navigation and
 * leave the visitor on the old page.
 */
export function getScopeError(to: RouteLocationNormalized): NuxtError | undefined {
  const pageScope: unknown = to.meta.tenancy
  const scopes = [getRuleScope(getRouteRules({ path: to.path }).appMiddleware), pageScope]
    .filter(scope => scope !== undefined && scope !== null && scope !== 'any')
  if (!scopes.length)
    return

  if (import.meta.dev && !isTenancyScope(pageScope) && scopes.includes(pageScope))
    console.warn(`[nuxt-tenancy] The page meta "tenancy" of "${to.path}" must be one of "tenant", "apex", "any". Got ${JSON.stringify(pageScope)}, so the page is served to no host.`)

  // A prerendered page is one file for every host, so its scope cannot hold
  // on the server: the browser checks it once it knows the tenant.
  if (import.meta.prerender)
    console.warn(`[nuxt-tenancy] "${to.path}" is prerendered and has the tenancy scope ${scopes.map(scope => JSON.stringify(scope)).join(' and ')}. A prerendered page is served to every host, which gets the 404 only once the page has loaded in the browser. Render the page on the server to keep it from the other hosts.`)

  // Without a resolution there is nothing to check the scope against: on
  // ignored paths, while prerendering, and in the browser on a prerendered
  // page until the tenant has arrived.
  const tenancy = useTenancyState().value?.tenancy
  if (!tenancy || scopes.every(scope => isInScope(scope, tenancy)))
    return

  return createError({
    fatal: import.meta.client,
    status: 404,
    statusText: `Page not found: ${to.fullPath}`,
    data: { path: to.fullPath },
  })
}
