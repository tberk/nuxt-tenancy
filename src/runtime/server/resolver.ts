import { createError, useServerHooks } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
// The default export of the app's `server/tenancy.ts`, or `null` without one.
import tenantResolver from '#nuxt-tenancy/resolver'
// The development override in `nuxt dev`, or `null` in a production build.
import devOverride from '#nuxt-tenancy/override'
import { normalizeHost } from '../shared/host'
import { TenancyConfigError } from '../shared/options'
import type { TenancyOverride } from '../shared/override'
import { getHostPlace, getPathRoot, getRequestHost, getTenantById, isApexLabel, matchHost, resolveUnmatched, runResolver } from '../shared/resolve'
import type { ResolvedTenancyOptions, Tenancy, TenancyResolvedContext, TenancyUnknownContext, Tenant } from '../shared/types'
import { createTenantLookup } from './lookup'
import type { TenantCacheTarget, TenantLookup } from './lookup'

// One cache for the life of the server. Left unset when the resolver is
// invalid, so every request fails with the same error.
let lookup: TenantLookup | undefined

export function getLookup(): TenantLookup {
  if (!tenantResolver)
    throw new TenancyConfigError('"resolvers" lists "lookup", or "path" with no "tenants" list, but the app has no "server/tenancy" file with a resolver.')
  lookup ??= createTenantLookup(tenantResolver)
  return lookup
}

/**
 * Drop the lookup resolver's cached answers for a tenant id, or for a host
 * (and a path on it), so the next request asks the resolver again. Call it
 * when a tenant is removed, suspended or changed, or a domain moves.
 *
 * The in-memory cache is per server instance: other instances keep their
 * answers until `maxAge` passes. With a `store` in the resolver's cache
 * options, the store's entries are removed too. Does nothing without a lookup
 * resolver.
 *
 * @example
 * ```ts
 * await db.tenants.update(id, { suspended: true })
 * await invalidateTenant({ id })
 * ```
 */
export async function invalidateTenant(target: TenantCacheTarget): Promise<void> {
  if (tenantResolver)
    await getLookup().invalidate(target)
}

/**
 * Drop every cached answer of the lookup resolver, in memory on this server
 * instance and in the cache's `store`. Does nothing without a lookup resolver.
 */
export async function clearTenantCache(): Promise<void> {
  if (tenantResolver)
    await getLookup().clear()
}

/** How a request resolved: its tenancy, its tenant, and its host as sent. */
export interface Resolved {
  tenancy: Tenancy
  tenant: Readonly<Tenant> | null
  /** The host as the request sent it, with its port. `null` when malformed. */
  rawHost: string | null
}

/**
 * The raw host of the request. On Nitro v2 the event builds its `Request` from
 * the `Host` header on first use, which throws for a host that makes no URL,
 * such as one with a port out of range. That is a malformed host, not an error.
 */
export function readRequestHost(event: RequestEvent, options: ResolvedTenancyOptions): string | null {
  try {
    return getRequestHost(getHeaders(event), options)
  }
  catch {
    return null
  }
}

/**
 * The request headers of an event: the `nuxt/server` event's, or on Nitro v2
 * those of an h3 event, as an auto-imported `defineEventHandler` gives it.
 */
export function getHeaders(event: RequestEvent): Headers {
  // An h3 v1 event has `headers`, and its `req` is the Node request, whose
  // headers are a plain object.
  const h3Event = event as unknown as { req?: { headers?: Headers }, headers?: Headers }
  const headers = h3Event.req?.headers
  return (typeof headers?.get === 'function' ? headers : h3Event.headers)!
}

/**
 * Resolve a host with the configured resolvers. `path` is the first path
 * segment for the `path` resolver, or `null` to leave it out. `header` is the
 * value the `header` resolver reads, which by default is the request's
 * `tenantHeader`.
 */
export async function resolveHost(event: RequestEvent, options: ResolvedTenancyOptions, rawHost: string | null, path: string | null, header?: string): Promise<Resolved> {
  const host = normalizeHost(rawHost)
  if (!host)
    return { tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }, tenant: null, rawHost: null }

  const match = matchHost(host, options.rootDomains)
  // `www` and reserved subdomains are never tenants, so neither the
  // `subdomain` resolver nor the lookup resolver is asked about them.
  const apexLabel = match.subdomain && isApexLabel(match.subdomain, options) ? match.subdomain : null
  // Where the host sits under the root domains, for a tenant's resolution.
  const place = getHostPlace(match)

  const input = {
    header: options.resolvers.includes('header') ? header ?? getHeaders(event).get(options.tenantHeader) : null,
    path,
  }

  for (const name of options.resolvers) {
    if (name === 'lookup') {
      if (apexLabel)
        continue
      const found = await getLookup().lookup(host, event, match)
      if (found === null)
        continue
      const tenant = typeof found === 'string' ? getTenantById(found, options) : found
      return { tenancy: { state: 'tenant', tenantId: tenant.id, host, resolver: name, ...place }, tenant, rawHost }
    }
    if (name === 'path') {
      // Only on a root domain or a subdomain in `apexSubdomains`, so every
      // other host is still checked.
      const rootDomain = input.path ? getPathRoot(host, options) : null
      if (!rootDomain || !input.path)
        continue
      const pathPrefix = `/${input.path}`
      // With a `tenants` list the segment is one of them. Without one, the
      // lookup resolver says whether the segment is a tenant.
      const found = options.tenants
        ? runResolver(name, host, options, input)
        : await getLookup().lookup(host, event, { rootDomain, subdomain: null, path: input.path })
      if (found === null)
        continue
      const tenant = typeof found === 'string' ? getTenantById(found, options) : found
      return { tenancy: { state: 'tenant', tenantId: tenant.id, host, resolver: name, ...place, pathPrefix }, tenant, rawHost }
    }
    const id = runResolver(name, host, options, input)
    if (id !== null)
      return { tenancy: { state: 'tenant', tenantId: id, host, resolver: name, ...place }, tenant: getTenantById(id, options), rawHost }
  }

  return { tenancy: resolveUnmatched(host, options), tenant: null, rawHost }
}

/**
 * Resolve a request: its host, or in `nuxt dev` the host and tenant header of
 * the development override, which the resolvers then run on as they would
 * in production. An overridden resolution is marked with the real host in
 * `overridden`, and its `rawHost` stays the real one, as that is where the
 * browser is.
 */
export async function resolveRequest(event: RequestEvent, options: ResolvedTenancyOptions, path: string | null, override: TenancyOverride | null = devOverride?.read(event) ?? null): Promise<Resolved> {
  const rawHost = readRequestHost(event, options)
  if (!override)
    return resolveHost(event, options, rawHost, path)
  const result = await resolveHost(event, options, override.host ?? rawHost, path, override.header)
  return { ...result, tenancy: { ...result.tenancy, overridden: { host: normalizeHost(rawHost) } }, rawHost }
}

type HookCaller = (name: string, context: TenancyResolvedContext | TenancyUnknownContext) => void | Promise<void>

/**
 * Call the server hook for a resolution: `tenancy:resolved` for a tenant or
 * the apex, `tenancy:unknown` for an unknown host.
 */
export async function callTenancyHook(event: RequestEvent, tenancy: Tenancy, tenant: Readonly<Tenant> | null): Promise<void> {
  const hooks = useServerHooks() as unknown as { callHook: HookCaller }
  if (tenancy.state === 'unknown')
    await hooks.callHook('tenancy:unknown', { event, tenancy })
  else
    await hooks.callHook('tenancy:resolved', { event, tenant, tenancy })
}

/** A resolver error as the response: a config error as it is, anything else as a 500. */
export function toResolutionError(error: unknown): unknown {
  if (error instanceof TenancyConfigError)
    return error
  console.error('[nuxt-tenancy] The tenant resolver failed:', error)
  return createError({ status: 500, statusText: 'Tenant Resolution Failed' })
}
