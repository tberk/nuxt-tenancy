import { Console } from 'node:console'
import { createError, useServerHooks } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
// The default export of the app's `server/tenancy.ts`, or `null` without one.
import tenantResolver from '#nuxt-tenancy/resolver'
// The development override in `nuxt dev`, or `null` in a production build.
import devOverride from '#nuxt-tenancy/override'
import { primaryHost } from '../shared/directory'
import { normalizeHost, requestProtocol } from '../shared/host'
import { TenancyConfigError } from '../shared/options'
import type { TenancyOverride } from '../shared/override'
import { deepFreeze, directoryOutcome, getHostPlace, getRequestHost, matchDirectory } from '../shared/resolve'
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

// URL checks and requests share the same compiled directory.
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
 * Invalidate each instance separately. Use the host for cached misses.
 * Does nothing without a lookup resolver.
 *
 * @example
 * ```ts
 * await db.tenants.update(id, { suspended: true })
 * await invalidateTenantLookup({ id })
 * ```
 */
export async function invalidateTenantLookup(target: TenantCacheTarget): Promise<void> {
  if (tenantResolver)
    await getLookup().invalidate(target)
}

/**
 * Drop every cached lookup on this instance. Does nothing without a resolver.
 */
export async function clearTenantLookupCache(): Promise<void> {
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
 * export default defineEventHandler(() => getTenantLookupCacheStats())
 * ```
 */
export function getTenantLookupCacheStats(): TenantCacheStats | null {
  return tenantResolver ? getLookup().stats() : null
}

/** How a request resolved: its tenancy, its tenant, and its host as sent. */
export interface Resolved {
  readonly tenancy: Tenancy
  readonly tenant: Readonly<Tenant> | null
  /** The host as the request sent it, with its port. `null` when malformed. */
  readonly rawHost: string | null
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

/** A directory miss is the only question sent to the app resolver. */
export async function resolveHost(options: ResolvedTenancyOptions, rawHost: string | null, trace?: ResolutionTrace | null): Promise<Resolved> {
  const host = normalizeHost(rawHost)
  if (!host)
    return { tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }, tenant: null, rawHost: null }

  const directory = matchDirectory(host, options)
  const { match } = directory
  trace?.step('directory', directory.state === 'tenant' ? directory.tenant.id : null)
  if (directory.state === 'unknown' && tenantResolver) {
    let tenant: Readonly<Tenant> | null
    try {
      const lookup = getLookup(options)
      tenant = trace
        ? await trace.lookup(report => lookup.lookup(match, report))
        : await lookup.lookup(match)
    }
    catch (error) {
      reportResolverError(error)
      throw createError({ status: 500, statusText: 'Tenant Resolution Failed' })
    }
    if (tenant) {
      const primary = tenant.primary ? primaryHost(tenant.primary, options.rootDomains, match.rootDomain) : host
      const tenancy: Tenancy = {
        state: 'tenant', tenantId: tenant.id, host, ...getHostPlace(match),
        source: 'lookup', address: { domain: host }, isPrimary: primary === null ? null : primary === host,
      }
      return { tenancy, tenant, rawHost }
    }
  }

  return { tenancy: directoryOutcome(directory), tenant: directory.state === 'tenant' ? directory.tenant : null, rawHost }
}

/** Resolve the simulated host only after validating the real request authority. */
export async function resolveRequest(event: RequestEvent, options: ResolvedTenancyOptions, override: TenancyOverride | null = devOverride?.read(event) ?? null, trace?: ResolutionTrace | null): Promise<Resolved> {
  const rawHost = readRequestHost(event, options)
  const real = normalizeHost(rawHost)
  const result = await resolveHost(options, real && override ? override.host : rawHost, trace)
  if (real && override)
    return deepFreeze({ ...result, tenancy: { ...result.tenancy, overridden: { host: real } }, rawHost })
  return deepFreeze(result)
}

// Nitro v2 can expose different wrappers for the same event. Its context is
// stable, and ordinary child requests on both builders get a new context.
const snapshots = new WeakMap<object, Promise<Resolved>>()

export function bindRequest(event: RequestEvent, options: ResolvedTenancyOptions, override?: TenancyOverride | null, trace?: ResolutionTrace | null): Promise<Resolved> {
  const context = event.context
  let snapshot = snapshots.get(context)
  if (!snapshot) {
    snapshot = resolveRequest(event, options, override, trace).then((result) => {
      // Keep bindings out of shallow context copies and prevent reassignment.
      Object.defineProperties(context, {
        tenant: { value: result.tenant },
        tenancy: { value: result.tenancy },
      })
      return result
    })
    snapshots.set(context, snapshot)
  }
  return snapshot
}

type HookCaller = (name: string, context: TenancyResolvedContext | TenancyUnknownContext) => void | Promise<void>

/**
 * Call the server hook for a resolution: `tenancy:resolved` for a tenant or
 * an apex or reserved host, `tenancy:unknown` for an unknown host.
 */
export async function callTenancyHook(event: RequestEvent, tenancy: Tenancy, tenant: Readonly<Tenant> | null): Promise<void> {
  const hooks = useServerHooks() as unknown as { callHook: HookCaller }
  if (tenancy.state === 'unknown')
    await hooks.callHook('tenancy:unknown', { event, tenancy })
  else
    await hooks.callHook('tenancy:resolved', { event, tenant, tenancy })
}
