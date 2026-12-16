import { getCurrentInstance } from 'vue'
import type { ComponentInternalInstance, VNode } from 'vue'
import { defineNuxtPlugin, showError, useRequestEvent, useRouter, useRuntimeConfig } from '#app'
import { PRERENDER_PREFIX_GLOBAL, TENANCY_ENDPOINT } from '../shared/paths'
import { toPublicTenant } from '../shared/resolve'
import type { TenancyResponse, TenancyState } from '../shared/types'
import { syncLinks } from './links'
import { cleanErrorPayload, findScopeError, getScopeError, pageNotFound, pageNotFoundPath } from './scope'
import { useTenancyState } from './state'

/** The part of the site config stack of `nuxt-site-config` that is used here. */
interface SiteConfigStack {
  push: (input: Record<string, unknown>) => unknown
}

export default defineNuxtPlugin({
  name: 'nuxt-tenancy',
  enforce: 'pre',
  async setup(nuxtApp) {
    const state = useTenancyState()

    // The `tenancy:resolved` app hook, once the state is known. Plugins after
    // this one register their hooks later, so until the app is created the
    // call waits for it.
    let created = false
    nuxtApp.hooks.hookOnce('app:created', () => {
      created = true
    })
    const resolved = () => {
      const call = () => {
        if (state.value?.tenancy)
          return (nuxtApp.hooks as unknown as { callHook: (name: string, state: TenancyState) => Promise<void> }).callHook('tenancy:resolved', state.value)
      }
      if (created)
        return call()
      nuxtApp.hooks.hookOnce('app:created', call)
    }

    // Nuxt's router puts the full URL in its default missing-page error.
    // Keep that 404 and a scope denial alike, without changing the route
    // itself or errors raised by a page or a server handler.
    useRouter().afterEach((to, _from, failure) => {
      if (failure || to.matched.length || to.fullPath === to.path)
        return
      if (pageNotFoundPath(nuxtApp.payload.error) === to.fullPath)
        nuxtApp.payload.error = pageNotFound(to.path, false)
    })

    // The route middleware lets the error page of the server hydrate without
    // a second error, so the route under it counts as reached. When the app
    // clears the error and stays, as `clearError()` with no redirect does,
    // the page of that route would render, so its scope is checked again.
    if (import.meta.client) {
      nuxtApp.hooks.hook('app:error:cleared', (options) => {
        if (options?.redirect)
          return
        // The error is cleared right after this hook.
        queueMicrotask(() => nuxtApp.runWithContext(() => {
          const error = findScopeError(useRouter().currentRoute.value)
          if (error)
            showError(error)
        }))
      })
    }

    if (import.meta.server) {
      if (nuxtApp.ssrContext?.error)
        cleanErrorPayload(nuxtApp.payload)
      const { tenant, tenancy } = useRequestEvent()?.context ?? {}
      // Resolution is skipped on ignored paths and while prerendering. The
      // state stays empty then, and the browser asks the server instead.
      if (tenancy) {
        state.value = { tenant: tenant ? toPublicTenant(tenant) : null, tenancy }
        resolved()
      }
      return
    }

    if (state.value) {
      resolved()
      return
    }

    // The page carries the site config of the build, so the tenant's is added
    // on top in the browser. What is on screen stays as rendered, and pages
    // the visitor navigates to read the tenant's. When this plugin runs before
    // the one of nuxt-site-config, its stack is not there yet.
    const applySiteConfig = (site: Record<string, unknown>) => {
      const push = () => {
        (nuxtApp as { $nuxtSiteConfig?: SiteConfigStack }).$nuxtSiteConfig?.push({ _context: 'nuxt-tenancy', ...site })
      }
      if ((nuxtApp as { $nuxtSiteConfig?: SiteConfigStack }).$nuxtSiteConfig)
        push()
      else
        nuxtApp.hooks.hookOnce('app:created', push)
    }

    const load = async () => {
      try {
        const { site, ...response } = await $fetch<TenancyResponse>(TENANCY_ENDPOINT, { baseURL: useRuntimeConfig().app.baseURL })
        state.value = response
        if (site)
          applySiteConfig(site)
      }
      catch (error) {
        // Vitest's `nuxt` environment of @nuxt/test-utils has no server, so
        // every test file would warn: tests set the tenant with `mockTenant`.
        if (!(window as { __NUXT_VITEST_ENVIRONMENT__?: boolean }).__NUXT_VITEST_ENVIRONMENT__)
          console.warn('[nuxt-tenancy] Could not resolve the tenant:', error)
        return
      }
      await resolved()
    }

    // A server-rendered page without a tenant was prerendered or served from an
    // ignored path. Resolving after hydration keeps the first client render
    // identical to the server's, so there is no hydration mismatch. Without
    // server rendering there is nothing to match, so the app waits instead.
    // `isHydrating` alone cannot tell the two apart: Nuxt sets it on every
    // client start, also for an `ssr: false` page.
    // A prerendered page below the prefix of a tenant in the path renders its
    // links with the prefix in the browser, which hydration leaves out of the
    // HTML, so they are written once the page has hydrated. The page's script
    // says when it served the page below a prefix: other pages are left alone.
    if (nuxtApp.isHydrating && nuxtApp.payload.serverRendered) {
      const prefixed = Boolean((window as unknown as Record<string, unknown>)[PRERENDER_PREFIX_GLOBAL])
      // The root component, which Nuxt sets up with this hook. The app's own
      // `_instance` is only set with devtools.
      let root: ComponentInternalInstance | null = null
      if (prefixed)
        nuxtApp.hooks.hookOnce('vue:setup', () => {
          root = getCurrentInstance()
        })
      nuxtApp.hooks.hookOnce('app:suspense:resolve', () => {
        if (prefixed)
          syncLinks(root?.subTree ?? (nuxtApp.vueApp._container as { _vnode?: VNode } | null)?._vnode)
        return nuxtApp.runWithContext(async () => {
          await load()
          // A prerendered page is the same file on every host, so its scope
          // is checked here, once the tenant is known: the route middleware
          // had nothing to check it against when the page loaded. A page on
          // an ignored path has no scope, on the server and here alike.
          if (!nuxtApp.payload.prerenderedAt || !state.value?.tenancy)
            return
          // The context of the app does not last past the `await` above.
          nuxtApp.runWithContext(() => {
            const error = getScopeError(useRouter().currentRoute.value)
            if (error)
              showError(error)
          })
        })
      })
    }
    else
      await load()
  },
})
