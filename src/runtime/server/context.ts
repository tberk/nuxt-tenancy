import { createError } from 'nuxt/server'
import type { RequestEvent, RequestEventContext } from 'nuxt/server'
import { getTenantList } from '../shared/resolve'
import type { Tenancy, Tenant } from '../shared/types'
import { getOptions } from './options'
import { bindRequest, callTenancyHook } from './resolver'
import { getContextTenant } from './tenant-context'

/** Any server event: the `nuxt/server` event, or an h3 event on Nitro v2. */
export interface TenancyEvent {
  context: RequestEventContext
}

/**
 * The tenant of the request, or `null` on apex and reserved hosts, for an unknown host in
 * `continue` mode, and on paths listed in `ignorePaths`.
 *
 * Without an event, the tenant of the enclosing `runWithTenant()` call, or
 * `null` outside one. Inside a request, pass the event: the request's tenant
 * is not read without it.
 */
export function getTenant(event?: TenancyEvent): Tenant | null {
  if (event)
    return (event.context.tenant as Tenant | null | undefined) ?? null
  return getContextTenant()
}

/**
 * The tenant of the request, or without an event the tenant of the enclosing
 * `runWithTenant()` call. Throws a 404 when there is none, so tenant-only
 * routes can skip the `null` check.
 */
export function requireTenant(event?: TenancyEvent): Tenant {
  const tenant = getTenant(event)
  if (!tenant)
    throw createError({ status: 404, statusText: 'Tenant Not Found' })
  return tenant
}

/**
 * The tenants listed in the `tenants` option, in that order, each with its
 * server-only fields, or `null` when the option is not set. Tenants that only
 * a lookup resolver knows are not listed: read those from where the resolver
 * does.
 *
 * Every caller gets every tenant, whatever the request's own. Send only
 * `id` and `public` to the browser.
 *
 * @example
 * ```ts
 * // server/api/tenants.get.ts
 * export default defineEventHandler(() =>
 *   (getTenants() ?? []).map(tenant => ({ id: tenant.id, public: tenant.public })))
 * ```
 */
export function getTenants(): readonly Readonly<Tenant>[] | null {
  return getTenantList(getOptions())
}

/**
 * How the request's host resolved: its `state` (`tenant`, `apex`, `reserved` or
 * `unknown`), the normalised host and the matched address or root domain.
 * `null` on paths listed in `ignorePaths`, which skip resolution.
 */
export function getTenancy(event: TenancyEvent): Tenancy | null {
  return (event.context.tenancy as Tenancy | undefined) ?? null
}

/**
 * Resolve the request's tenant now, for a route on a path listed in
 * `ignorePaths`, which skip resolution. Sets the tenant on the event, so
 * `getTenant(event)` returns it afterwards, calls the `tenancy:resolved` or
 * `tenancy:unknown` hook, and returns the resolution. An unknown host is
 * returned without a 404. Reuses an existing resolution on this request.
 *
 * @example
 * ```ts
 * // server/api/webhooks/billing.post.ts, with ignorePaths: ['/api/webhooks']
 * export default defineEventHandler(async (event) => {
 *   const tenancy = await resolveTenancy(event)
 *   if (tenancy.state !== 'tenant')
 *     return null
 *   // ...
 * })
 * ```
 */
export async function resolveTenancy(event: TenancyEvent): Promise<Tenancy> {
  const known = getTenancy(event)
  if (known)
    return known
  let pending = onDemand.get(event.context)
  if (!pending) {
    const request = event as RequestEvent
    pending = bindRequest(request, getOptions()).then(async ({ tenancy, tenant }) => {
      await callTenancyHook(request, tenancy, tenant)
      return tenancy
    })
    onDemand.set(event.context, pending)
  }
  return pending
}

const onDemand = new WeakMap<object, Promise<Tenancy>>()
