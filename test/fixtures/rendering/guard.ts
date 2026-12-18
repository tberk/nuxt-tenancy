import { findScopeError, getRouteScopes } from '../../../src/runtime/app/scope'
import { useTenancyState } from '../../../src/runtime/app/state'
import { toPublicTenant } from '../../../src/runtime/shared/resolve'
import type { TenancyState } from '../../../src/runtime/shared/types'

// Validate the lookup-only fixture's wire format, including host and
// consistency between the two public readers. Never infer apex from null.
function valid({ tenancy, tenant }: TenancyState) {
  if (!tenancy || tenancy.host !== location.hostname || tenancy.rootDomain !== 'localhost')
    return false
  if (tenancy.subdomain !== (tenancy.host === 'localhost' ? undefined : tenancy.host.split('.')[0]))
    return false
  if (tenancy.state === 'apex' || tenancy.state === 'reserved')
    return tenant === null && tenancy.tenantId === null
      && (tenancy.state === 'reserved' ? tenancy.host === 'admin.localhost' : tenancy.host === 'localhost')
  return tenancy.state === 'tenant' && tenancy.source === 'lookup' && !!tenancy.subdomain && tenancy.subdomain !== 'admin'
    && typeof tenant?.id === 'string' && !!tenant.id && tenant.id.trim() === tenant.id && tenancy.tenantId === tenant.id
    && typeof tenant.public?.name === 'string'
}

export default defineNuxtPlugin({
  enforce: 'pre',
  setup(app) {
    const state = useTenancyState()
    const router = useRouter()
    const error = useError()
    const baseURL = useRuntimeConfig().app.baseURL
    let pending: Promise<void> | undefined
    if (import.meta.server) {
      const { tenant, tenancy } = useRequestEvent()!.context
      if (tenancy)
        state.value = { tenant: tenant ? toPublicTenant(tenant) : null, tenancy }
    }

    async function load() {
      try {
        const data = await $fetch<TenancyState>('/__tenancy', { baseURL, retry: 0, redirect: 'error' })
        if (valid(data))
          state.value = data
      }
      catch {
        // A settled request with no valid state stays failed until reload.
      }
    }

    const unavailable = () => createError({ status: 503, statusText: 'Tenancy unavailable', fatal: true })
    if (import.meta.client) {
      if (!state.value && !error.value) {
        if (app.payload.prerenderedAt)
          app.hook('app:suspense:resolve', () => {
            pending ??= load()
          })
        else
          pending = load()
      }
      // clearError may skip router guards, including on duplicate redirects.
      // Recheck synchronously before Vue can mount anything under the error.
      watch(error, (value) => {
        if (!value) {
          const denied = state.value ? app.runWithContext(() => findScopeError(router.currentRoute.value)) : unavailable()
          if (denied)
            error.value = denied
        }
      }, { flush: 'sync' })
    }

    addRouteMiddleware(async (to) => {
      if (import.meta.client && app.isHydrating && app.payload.serverRendered && error.value)
        return
      if (import.meta.prerender || (app.isHydrating && app.payload.prerenderedAt && to.path === app.payload.path)) {
        if (getRouteScopes(to).some(({ scope }) => scope !== 'any'))
          return unavailable()
        return
      }
      if (pending) {
        document.body.dataset.waiting = to.path
        await pending
      }
      if (!state.value)
        return unavailable()
      return app.runWithContext(() => findScopeError(to))
    }, { global: true })
  },
})
