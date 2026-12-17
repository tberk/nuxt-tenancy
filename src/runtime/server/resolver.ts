import { Console } from 'node:console'
import { createError, useServerHooks } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
// The default export of the app's `server/tenancy.ts`, or `null` without one.
import tenantResolver from '#nuxt-tenancy/resolver'
// The development override in `nuxt dev`, or `null` in a production build.
import devOverride from '#nuxt-tenancy/override'
import { normalizeHost, requestProtocol } from '../shared/host'
import { TenancyConfigError } from '../shared/options'
import type { TenancyOverride } from '../shared/override'
import { bareTenant, getHostPlace, getRequestHost, getTenantById, matchDirectory, resolveUnmatched, runResolver } from '../shared/resolve'
import type { ResolvedTenancyOptions, Tenancy, TenancyResolvedContext, TenancyUnknownContext, Tenant } from '../shared/types'
import { createTenantLookup } from './lookup'
import { getOptions } from './options'
import type { TenantCacheStats, TenantCacheTarget, TenantLookup } from './lookup'
import type { ResolutionTrace } from './recorder'

// Nuxt can embed global console output in development HTML. Keep resolver
// diagnostics on the server, including when a page catches a failed URL check.
const resolverLog = new Console(process.stderr)

function reportResolverError(error: unknown) {
  // Avoid dumping arbitrary objects or extra properties such as request headers.
  let detail = 'The resolver threw a value without an error message.'
  try {
    const message = error instanceof Error ? error.stack ?? error.message : error
    if (typeof message === 'string' && message)
      detail = message
  }
  catch {
    // Even reading the stack of an application error can throw.
  }
  resolverLog.error('[nuxt-tenancy] The tenant resolver failed:', detail)
}

// URL checks may filter the resolver list, but share the same compiled directory.
const lookups = new WeakMap<ResolvedTenancyOptions['index'], TenantLookup>()

function getLookup(directory = getOptions()): TenantLookup {
  if (!tenantResolver)
    throw new TenancyConfigError('Lookup requires a server/tenancy resolver.')
  let lookup = lookups.get(directory.index)
  if (!lookup) {
    lookup = createTenantLookup(tenantResolver, { directory })
    lookups.set(directory.index, lookup)
  }
  return lookup
}

/**
 * Drop the lookup resolver's cached answers for a tenant id, or for a host
 * so the next request asks the resolver again. Call it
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

/**
 * The numbers of the lookup resolver's cache on this server instance: the
 * answers it keeps in memory, its limits, and the lookups since the instance
 * started, by where their answer came from. `null` without a lookup resolver.
 *
 * The numbers are per server instance and start again with it. Clearing the
 * cache empties `entries` and leaves `lookups` as they are.
 *
 * @example
 * ```ts
 * // server/api/admin/tenant-cache.get.ts
 * export default defineEventHandler(() => getTenantCacheStats())
 * ```
 */
export function getTenantCacheStats(): TenantCacheStats | null {
  return tenantResolver ? getLookup().stats() : null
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
    const headers = getHeaders(event)
    return requestProtocol(headers, options, 'http') ? getRequestHost(headers, options) : null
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
 * `tenantHeader`. `trace` is told of each resolver that is asked, in `nuxt
 * dev` with DevTools, for the Requests view of its Tenancy tab.
 */
export async function resolveHost(event: RequestEvent, options: ResolvedTenancyOptions, rawHost: string | null, path: string | null, header?: string, trace?: ResolutionTrace | null): Promise<Resolved> {
  const host = normalizeHost(rawHost)
  if (!host)
    return { tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }, tenant: null, rawHost: null }

  const directory = matchDirectory(host, options)
  const { match } = directory
  const place = getHostPlace(match)

  const input = {
    header: options.resolvers.includes('header') ? header ?? getHeaders(event).get(options.tenantHeader) : null,
    path,
  }

  for (const name of options.resolvers) {
    if (name === 'lookup') {
      if (directory.state !== 'unknown') {
        trace?.step(name)
        continue
      }
      let tenant: Readonly<Tenant> | null
      try {
        tenant = trace
          ? await trace.lookup(name, report => getLookup(options).lookup(match, report))
          : await getLookup(options).lookup(match)
      }
      catch (error) {
        reportResolverError(error)
        // Other callers, including URL checks and on-demand resolution, can
        // run outside the middleware. Never forward a resolver's error.
        throw createError({ status: 500, statusText: 'Tenant Resolution Failed' })
      }
      if (tenant === null)
        break
      return { tenancy: { state: 'tenant', tenantId: tenant.id, host, resolver: name, ...place }, tenant, rawHost }
    }
    const id = runResolver(name, host, options, input, directory)
    trace?.step(name, id)
    if (id !== null) {
      const tenant = name !== 'header' && name !== 'path' && directory.state === 'tenant'
        ? directory.tenant
        : getTenantById(id, options) ?? bareTenant(id)
      const prefix = name === 'path' ? { pathPrefix: `/${input.path}` } : {}
      return { tenancy: { state: 'tenant', tenantId: id, host, resolver: name, ...place, ...prefix }, tenant, rawHost }
    }
  }

  return { tenancy: resolveUnmatched(host, directory), tenant: null, rawHost }
}

/**
 * Resolve a request: its host, or in `nuxt dev` the host and tenant header of
 * the development override, which the resolvers then run on as they would
 * in production. An overridden resolution is marked with the real host in
 * `overridden`, and its `rawHost` stays the real one, as that is where the
 * browser is.
 */
export async function resolveRequest(event: RequestEvent, options: ResolvedTenancyOptions, path: string | null, override: TenancyOverride | null = devOverride?.read(event) ?? null, trace?: ResolutionTrace | null): Promise<Resolved> {
  const rawHost = readRequestHost(event, options)
  if (!override || !normalizeHost(rawHost))
    return resolveHost(event, options, rawHost, path, undefined, trace)
  const result = await resolveHost(event, options, override.host ?? rawHost, path, override.header, trace)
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
