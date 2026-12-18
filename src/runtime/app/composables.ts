import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { createError } from '#app'
import type { PublicTenant, Tenancy } from '../shared/types'
import { useTenancyState } from './state'

/**
 * The public part of the request's tenant: its `id` and its `public` data.
 * `null` on the apex, for an unknown host in `continue` mode, and on pages
 * whose tenant is resolved in the browser until it arrives.
 */
export function useTenant(): ComputedRef<PublicTenant | null> {
  const state = useTenancyState()
  return computed(() => state.value?.tenant ?? null)
}

/**
 * How the request's host resolved: its `state` (`tenant`, `apex`, `reserved` or
 * `unknown`), the normalised host and the matched address or root domain.
 * `null` until the tenant is resolved.
 */
export function useTenancy(): ComputedRef<Tenancy | null> {
  const state = useTenancyState()
  return computed(() => state.value?.tenancy ?? null)
}

/**
 * The public part of the request's tenant, for tenant-only pages. Throws a
 * fatal 404, which shows the error page, when there is no tenant.
 *
 * Named apart from the server's `requireTenant(event)`: typed `$fetch` and
 * `useFetch` type-check server routes in the app's TypeScript project, where
 * one auto-imported name would stand for both.
 */
export function useRequiredTenant(): PublicTenant {
  const tenant = useTenancyState().value?.tenant
  if (!tenant)
    throw createError({ status: 404, statusText: 'Tenant Not Found', fatal: true })
  return tenant
}
