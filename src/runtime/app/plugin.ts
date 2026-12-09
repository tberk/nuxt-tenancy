import { defineNuxtPlugin, useRequestEvent, useRuntimeConfig } from '#app'
import { TENANCY_ENDPOINT } from '../shared/paths'
import { toPublicTenant } from '../shared/resolve'
import type { TenancyResponse, TenancyState } from '../shared/types'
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

    if (import.meta.server) {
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
    if (nuxtApp.isHydrating && nuxtApp.payload.serverRendered)
      nuxtApp.hooks.hookOnce('app:suspense:resolve', () => nuxtApp.runWithContext(load))
    else
      await load()
  },
})
