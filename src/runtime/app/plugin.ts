import { defineNuxtPlugin, useRequestEvent, useRuntimeConfig } from '#app'
import { TENANCY_ENDPOINT } from '../shared/paths'
import { toPublicTenant } from '../shared/resolve'
import type { TenancyState } from '../shared/types'
import { useTenancyState } from './state'

export default defineNuxtPlugin({
  name: 'nuxt-tenancy',
  enforce: 'pre',
  async setup(nuxtApp) {
    const state = useTenancyState()

    if (import.meta.server) {
      const { tenant, tenancy } = useRequestEvent()?.context ?? {}
      // Resolution is skipped on ignored paths and while prerendering. The
      // state stays empty then, and the browser asks the server instead.
      if (tenancy)
        state.value = { tenant: tenant ? toPublicTenant(tenant) : null, tenancy }
      return
    }

    if (state.value)
      return

    const load = async () => {
      try {
        state.value = await $fetch<TenancyState>(TENANCY_ENDPOINT, { baseURL: useRuntimeConfig().app.baseURL })
      }
      catch (error) {
        console.warn('[nuxt-tenancy] Could not resolve the tenant:', error)
      }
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
