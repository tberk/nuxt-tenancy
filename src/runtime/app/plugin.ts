import { defineNuxtPlugin, useError, useRequestEvent, useRouter, useRuntimeConfig, useState } from '#app'
import type { RouteLocationNormalized } from 'vue-router'
import type { RequestEventContext } from 'nuxt/schema'
import { computed, shallowRef, toRaw, watch } from 'vue'
import { normalizeHost } from '../shared/host'
import { isIgnoredPath, TENANCY_ENDPOINT } from '../shared/paths'
import { deepFreeze, toPublicTenant } from '../shared/resolve'
import { stripBase } from '../shared/scope'
import type { TenancyState } from '../shared/types'
import { findScopeError } from './scope'
import { documentKey } from './state'
import type { Bootstrap, DocumentTenancy } from './state'
import { validResponse } from './validate'

interface SiteConfigStack {
  push: (input: Record<string, unknown>) => unknown
}

function exclusions(): string[] {
  if (import.meta.server)
    return (useRuntimeConfig().tenancy as { ignorePaths: string[] }).ignorePaths
  const paths = document.querySelector<HTMLMetaElement>('meta[name="nuxt-tenancy-exclusions"]')?.content
  return paths ? JSON.parse(decodeURIComponent(paths)) : []
}

export default defineNuxtPlugin({
  name: 'nuxt-tenancy',
  enforce: 'pre',
  setup(app) {
    const router = useRouter()
    const baseURL = useRuntimeConfig().app.baseURL
    const paths = exclusions()
    const ignored = (path: string) => isIgnoredPath(path, paths)
    const snapshot = useState<TenancyState | null>('nuxt-tenancy', () => null)
    const bootstrap = shallowRef<Bootstrap>({ status: 'skipped' })
    // During middleware the committed route is still the previous page.
    // Restore it on cancellation without undoing a newer navigation.
    const target = shallowRef<RouteLocationNormalized>()
    const current = computed<Bootstrap>(() => ignored((target.value ?? router.currentRoute.value).path) ? { status: 'skipped' } : bootstrap.value)
    if (import.meta.client && paths.length) {
      const finish = (to: RouteLocationNormalized) => {
        if (target.value === to)
          target.value = undefined
      }
      router.afterEach(finish)
      router.onError((_, to) => finish(to))
    }
    let pending: Promise<void> | undefined
    // Nuxt's Vitest environment has no Nitro server. Only mockTenant
    // supplies a state there. Real browser tests also set import.meta.test.
    const mock = import.meta.client && import.meta.test && !!(window as { __NUXT_VITEST_ENVIRONMENT__?: boolean }).__NUXT_VITEST_ENVIRONMENT__
    const binding: DocumentTenancy = {
      mock,
      bootstrap,
      current,
      ignored,
      enter: (to) => {
        if (import.meta.client && paths.length)
          target.value = to
      },
      ready: () => {
        if (import.meta.client && bootstrap.value.status === 'skipped')
          pending = load()
        return pending
      },
    }
    Object.defineProperty(app, documentKey, { value: binding })

    const notify = (state: TenancyState) => {
      return (app.hooks as unknown as { callHook: (name: string, state: TenancyState) => Promise<void> }).callHook('tenancy:resolved', state)
    }

    if (import.meta.server) {
      const { tenant, tenancy }: RequestEventContext = useRequestEvent()?.context ?? {}
      if (tenancy && !ignored(router.currentRoute.value.path))
        snapshot.value = deepFreeze({ tenant: tenant ? toPublicTenant(tenant) : null, tenancy })
    }

    if (snapshot.value) {
      const state = toRaw(snapshot.value)
      if (import.meta.client && !validResponse(state, normalizeHost(location.hostname) ?? '', import.meta.dev)) {
        bootstrap.value = { status: 'failed' }
      }
      else {
        bootstrap.value = { status: 'resolved', state: deepFreeze(state) }
        // Let application plugins register their listeners first.
        app.hooks.hookOnce('app:created', () => notify(state))
      }
    }
    if (import.meta.server)
      return

    const error = useError()
    // clearError can skip router guards, including on duplicate redirects.
    // Recheck synchronously before Vue can mount anything under the error.
    watch(error, (value) => {
      if (!value) {
        app.runWithContext(() => {
          const denied = findScopeError(router.currentRoute.value)
          if (denied)
            error.value = denied
        })
      }
    }, { flush: 'sync' })

    async function load() {
      bootstrap.value = { status: 'pending' }
      try {
        const response = await $fetch<unknown>(TENANCY_ENDPOINT, { baseURL, retry: 0, redirect: 'error', cache: 'no-store' })
        const host = normalizeHost(location.hostname)
        if (!host || !validResponse(response, host, import.meta.dev)) {
          bootstrap.value = { status: 'failed' }
          return
        }
        const { tenant, tenancy, site } = response
        if (site)
          (app as { $nuxtSiteConfig?: SiteConfigStack }).$nuxtSiteConfig?.push({ _context: 'nuxt-tenancy', ...site })
        const state = deepFreeze({ tenant, tenancy })
        bootstrap.value = { status: 'resolved', state }
        await notify(state)
      }
      catch {
        // Never attach an untrusted response, URL or fetch error to Nuxt's error.
        bootstrap.value = { status: 'failed' }
      }
    }

    if (snapshot.value || ignored(stripBase(location.pathname, baseURL)))
      return
    if (app.payload.serverRendered && app.payload.prerenderedAt) {
      app.hooks.hookOnce('app:suspense:resolve', () => {
        void binding.ready()
      })
    }
    else if (app.payload.serverRendered) {
      // Only a shared prerender or an exclusion may intentionally omit state.
      bootstrap.value = { status: 'failed' }
    }
    else if (!mock) {
      // Also cover apps without a pages router. The guard shares this promise.
      app.hooks.hookOnce('app:created', binding.ready)
    }
  },
})
