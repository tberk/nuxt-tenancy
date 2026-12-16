import { createError, getRouteRules, useError, useNuxtApp } from '#app'
import type { NuxtApp, NuxtError } from '#app'
import type { RouteLocationNormalized } from 'vue-router'
import type { DevtoolsScopeSourceName } from '../shared/devtools'
import { getRuleScope, isInScope, isTenancyScope, warnInvalidScope } from '../shared/scope'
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
 * so the two are answered alike. In the browser it is fatal: Nuxt then shows
 * the error page at the new URL, where a plain error would cancel the
 * navigation and leave the visitor on the old page.
 */
export function getScopeError(to: RouteLocationNormalized): NuxtError | undefined {
  // The server answered this page with an error page, which the browser is
  // taking over: the 404 of the scope, or an error from before the check.
  // Either way the error page stays up, as it does for a URL that no page
  // matches, where an error from here would be reported as a second one, a
  // failure of the app to start. The plugin checks the route again when the
  // app clears the error.
  if (isHydratingError())
    return
  return findScopeError(to)
}

/** Whether the app is hydrating an error page that the server rendered. */
function isHydratingError(): boolean {
  if (!import.meta.client)
    return false
  const nuxtApp = useNuxtApp()
  return Boolean(nuxtApp.isHydrating && nuxtApp.payload.serverRendered && useError().value)
}

/** A source of a route's scope and the scope it sets, which may be invalid. */
export interface RouteScope {
  source: DevtoolsScopeSourceName
  scope: unknown
}

/**
 * The scopes a route has, in the order they are checked: the one its
 * `tenancy` route rules give it, then the one its page sets. Sources that set
 * none are left out. The check and the DevTools tab both read them here.
 */
export function getRouteScopes(to: Pick<RouteLocationNormalized, 'path' | 'meta'>): RouteScope[] {
  const scopes: RouteScope[] = [
    { source: 'rule', scope: getRuleScope(getRouteRules({ path: to.path }).appMiddleware) },
    { source: 'page', scope: to.meta.tenancy },
  ]
  return scopes.filter(({ scope }) => scope !== undefined && scope !== null)
}

/** {@link getScopeError}, also while an error page hydrates. */
export function findScopeError(to: RouteLocationNormalized): NuxtError | undefined {
  const pageScope: unknown = to.meta.tenancy
  const scopes = getRouteScopes(to)
    .map(({ scope }) => scope)
    .filter(scope => scope !== 'any')
  if (!scopes.length)
    return

  // The build reads a scope that is written out in the page and fails on an
  // invalid one. A value it cannot read, such as a variable, is only known
  // here, where the page would otherwise be a 404 that nothing explains.
  if (!isTenancyScope(pageScope) && scopes.includes(pageScope))
    warnInvalidScope(`The page meta "tenancy" of "${to.matched.at(-1)?.path ?? to.path}"`, pageScope)

  // A prerendered page is one file for every host, so its scope cannot hold
  // on the server: the browser checks it once it knows the tenant.
  if (import.meta.prerender)
    console.warn(`[nuxt-tenancy] "${to.path}" is prerendered and has the tenancy scope ${[...new Set(scopes.map(scope => JSON.stringify(scope)))].join(' and ')}. A prerendered page is served to every host, which gets the 404 only once the page has loaded in the browser. Render the page on the server to keep it from the other hosts.`)

  // Without a resolution there is nothing to check the scope against: on
  // ignored paths, while prerendering, and in the browser on a prerendered
  // page until the tenant has arrived.
  const tenancy = useTenancyState().value?.tenancy
  if (!tenancy || scopes.every(scope => isInScope(scope, tenancy)))
    return

  return pageNotFound(to.path, import.meta.client)
}

/** The query and fragment can contain private values. Keep only the route path. */
export function pageNotFound(path: string, fatal: boolean): NuxtError {
  return createError({
    fatal,
    status: 404,
    statusText: `Page not found: ${path}`,
    data: { path },
  })
}

/** Recognise the default router 404 and the matching scope error. */
export function pageNotFoundPath(error: NuxtError | undefined): string | undefined {
  const path = (error?.data as { path?: unknown } | undefined)?.path
  if (typeof path === 'string' && error?.status === 404 && error.statusText === `Page not found: ${path}`)
    return path
}

/**
 * Nuxt copies the original URL into both fields on an error render. Leave
 * the URL of the request and the route the error page renders on alone.
 */
export function cleanErrorPayload(payload: NuxtApp['payload']): void {
  const error = payload.error as (NuxtError & { url?: string }) | undefined
  if (error?.status !== 404 || typeof error.url !== 'string')
    return
  if (error.statusText !== 'Unknown Host' && pageNotFoundPath(error) === undefined)
    return
  error.url = error.url.replace(/[?#].*$/, '')
  if (payload.path)
    payload.path = payload.path.replace(/[?#].*$/, '')
}
