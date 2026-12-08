import { createError } from 'nuxt/server'
import type { RequestEventContext } from 'nuxt/server'
import type { Tenant, TenantResolution } from '../shared/types'

/** Any server event: the `nuxt/server` event, or an h3 event on Nitro v2. */
export interface TenancyEvent {
  context: RequestEventContext
}

/**
 * The tenant of the request, or `null` on the apex, for an unknown host in
 * `continue` mode, and on paths listed in `ignorePaths`.
 */
export function getTenant(event: TenancyEvent): Tenant | null {
  return (event.context.tenant as Tenant | null | undefined) ?? null
}

/**
 * The tenant of the request. Throws a 404 when there is none, so tenant-only
 * routes can skip the `null` check.
 */
export function requireTenant(event: TenancyEvent): Tenant {
  const tenant = getTenant(event)
  if (!tenant)
    throw createError({ status: 404, statusText: 'Tenant Not Found' })
  return tenant
}

/**
 * How the request's host resolved: its `state` (`tenant`, `apex` or
 * `unknown`), the normalised host and the matching resolver or root domain.
 * `null` on paths listed in `ignorePaths`, which skip resolution.
 */
export function getTenancy(event: TenancyEvent): TenantResolution | null {
  return (event.context.tenancy as TenantResolution | undefined) ?? null
}
