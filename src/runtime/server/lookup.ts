import type { RequestEvent } from 'nuxt/schema'
import { TenancyConfigError } from '../shared/options'
import { deepFreeze } from '../shared/resolve'
import type { HostMatch } from '../shared/resolve'
import type { Tenant, TenantDefinition } from '../shared/types'

/**
 * What the resolver in `server/tenancy.ts` returns for a host: a tenant id or
 * a tenant with its data, as in the `tenants` option, or `null` (or
 * `undefined`) when the host has no tenant.
 */
export type TenantLookupResult = TenantDefinition | null | undefined

/** How the resolver's answers are cached in memory, per server instance. */
export interface TenantResolverCacheOptions {
  /**
   * The most hosts kept with a tenant, and as many without one. When full,
   * the host used longest ago is dropped first, so a flood of unknown hosts
   * cannot grow the cache or push out a tenant. Path segments that the `path`
   * resolver asks about are counted apart from hosts, in the same way.
   *
   * @default 1000
   */
  maxEntries?: number
  /**
   * How long a tenant is kept, in seconds, like `maxAge` in Nitro's caches.
   *
   * @default 60
   */
  maxAge?: number
  /**
   * How long a host without a tenant is kept, in seconds. Shorter than
   * `maxAge`, so a newly added tenant is found soon.
   *
   * @default 10
   */
  unknownMaxAge?: number
}

/** The resolver in `server/tenancy.ts`, as `defineTenantResolver()` takes it. */
export interface TenantResolverDefinition {
  /**
   * Find the tenant for a normalised host, such as with a database or API
   * lookup. The answer is cached per host and shared by all requests to that
   * host, so it must depend on the host alone. Concurrent requests for a host
   * share one call, made with the first request's event.
   *
   * `match` says where the host sits under `rootDomains`: its `subdomain`,
   * such as `acme` for `acme.example.com`, is the slug to look up for tenants
   * served on subdomains.
   *
   * With the `path` resolver and no `tenants` list, the resolver is also asked
   * about the first path segment on a root domain: `match.path` is then the
   * slug to look up, such as `acme` for `example.com/acme/pricing`, and the
   * answer is cached per host and segment. It is `null` when the question is
   * about the host.
   */
  resolve: (host: string, event: RequestEvent, match: HostMatch) => TenantLookupResult | Promise<TenantLookupResult>
  /**
   * How answers are cached. `false` turns the cache off, so every request
   * calls `resolve`, while concurrent requests for a host still share a call.
   */
  cache?: TenantResolverCacheOptions | false
}

/**
 * Define the resolver for `server/tenancy.ts`. Takes the `resolve` function
 * alone, or an object with `resolve` and `cache` options.
 *
 * @example
 * ```ts
 * // server/tenancy.ts
 * export default defineTenantResolver(async (host, event, { subdomain }) => {
 *   const row = subdomain
 *     ? await db.tenants.findBySlug(subdomain)
 *     : await db.tenants.findByDomain(host)
 *   return row && { id: row.slug, public: { name: row.name }, plan: row.plan }
 * })
 * ```
 */
export function defineTenantResolver(definition: TenantResolverDefinition | TenantResolverDefinition['resolve']): TenantResolverDefinition {
  return typeof definition === 'function' ? { resolve: definition } : definition
}

/** A tenant from the resolver: an id to look up in `tenants`, or the tenant itself. */
export type LookedUpTenant = string | Readonly<Tenant>

export interface TenantLookup {
  /** The resolver's answer for a normalised host, from the cache when there. */
  lookup: (host: string, event: RequestEvent, match?: HostMatch) => Promise<LookedUpTenant | null>
  /** The number of hosts, and paths on hosts, in the cache. */
  readonly size: number
}

export interface TenantLookupOptions {
  /** The clock, in milliseconds. For tests. */
  now?: () => number
}

const DEFAULT_CACHE: Required<TenantResolverCacheOptions> = {
  maxEntries: 1000,
  maxAge: 60,
  unknownMaxAge: 10,
}

const NO_MATCH: HostMatch = Object.freeze({ rootDomain: null, subdomain: null, path: null })

interface Entry {
  value: LookedUpTenant | null
  expires: number
}

/**
 * Wrap the resolver from `server/tenancy.ts` in a bounded in-memory cache that
 * keeps hosts without a tenant for a shorter time, and shares one call among
 * concurrent requests for a host. Errors are not cached.
 */
export function createTenantLookup(input: unknown, options: TenantLookupOptions = {}): TenantLookup {
  const definition = toDefinition(input)
  const cache = resolveCacheOptions(definition.cache)
  const now = options.now ?? Date.now

  // Answers are kept in four groups, each with room for `maxEntries`: hosts
  // and paths, with and without a tenant. A flood of random paths or hosts
  // then only pushes out other misses, never a tenant, and paths never push
  // out hosts.
  const groups = { host: createGroup(), path: createGroup() }
  const pending = new Map<string, Promise<LookedUpTenant | null>>()

  // A Map iterates in insertion order. Re-inserting an entry on every hit
  // keeps the least recently used key first, which is the one evicted.
  function createGroup() {
    return { found: new Map<string, Entry>(), missed: new Map<string, Entry>() }
  }

  function read(group: ReturnType<typeof createGroup>, key: string): Entry | undefined {
    for (const entries of [group.found, group.missed]) {
      const entry = entries.get(key)
      if (!entry)
        continue
      entries.delete(key)
      if (entry.expires <= now())
        return undefined
      entries.set(key, entry)
      return entry
    }
    return undefined
  }

  function write(group: ReturnType<typeof createGroup>, key: string, value: LookedUpTenant | null): void {
    group.found.delete(key)
    group.missed.delete(key)
    const maxAge = value === null ? cache.unknownMaxAge : cache.maxAge
    if (maxAge <= 0 || cache.maxEntries <= 0)
      return
    const entries = value === null ? group.missed : group.found
    while (entries.size >= cache.maxEntries)
      entries.delete(entries.keys().next().value!)
    entries.set(key, { value, expires: now() + maxAge * 1000 })
  }

  function lookup(host: string, event: RequestEvent, match: HostMatch = NO_MATCH): Promise<LookedUpTenant | null> {
    // A host has no slash, so a host and a path on it never share a key.
    const key = match.path ? `${host}/${match.path}` : host
    const group = match.path ? groups.path : groups.host
    const entry = read(group, key)
    if (entry)
      return Promise.resolve(entry.value)

    let promise = pending.get(key)
    if (!promise) {
      promise = Promise.resolve()
        .then(() => definition.resolve(host, event, match))
        .then(toTenant)
        .then(
          (value) => {
            pending.delete(key)
            write(group, key, value)
            return value
          },
          (error: unknown) => {
            pending.delete(key)
            throw error
          },
        )
      pending.set(key, promise)
    }
    return promise
  }

  return {
    lookup,
    get size() {
      return groups.host.found.size + groups.host.missed.size + groups.path.found.size + groups.path.missed.size
    },
  }
}

function toDefinition(input: unknown): TenantResolverDefinition {
  if (typeof input === 'function')
    return { resolve: input as TenantResolverDefinition['resolve'] }
  if (typeof input === 'object' && input !== null && typeof (input as TenantResolverDefinition).resolve === 'function')
    return input as TenantResolverDefinition
  throw new TenancyConfigError('The default export of "server/tenancy" must be a resolver from defineTenantResolver().')
}

function resolveCacheOptions(options: TenantResolverDefinition['cache']): Required<TenantResolverCacheOptions> {
  if (options === false)
    return { ...DEFAULT_CACHE, maxEntries: 0 }
  if (options === undefined)
    return DEFAULT_CACHE
  if (typeof options !== 'object' || options === null)
    throw new TenancyConfigError('The "cache" option of the tenant resolver must be an object or false.')
  const resolved = { ...DEFAULT_CACHE }
  for (const key of Object.keys(DEFAULT_CACHE) as (keyof TenantResolverCacheOptions)[]) {
    const value = options[key]
    if (value === undefined)
      continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
      throw new TenancyConfigError(`The "cache.${key}" option of the tenant resolver must be a number of 0 or more. Got "${String(value)}".`)
    resolved[key] = value
  }
  return resolved
}

function toTenant(result: TenantLookupResult): LookedUpTenant | null {
  if (result === null || result === undefined)
    return null
  if (typeof result === 'string') {
    if (!result.trim())
      throw new TypeError('[nuxt-tenancy] The tenant resolver returned an empty tenant id.')
    return result
  }
  if (typeof result !== 'object' || Array.isArray(result) || typeof result.id !== 'string' || !result.id.trim())
    throw new TypeError('[nuxt-tenancy] The tenant resolver must return a tenant id, an object with an `id`, or null.')
  if (result.public !== undefined && (typeof result.public !== 'object' || result.public === null || Array.isArray(result.public)))
    throw new TypeError(`[nuxt-tenancy] The tenant resolver returned tenant "${result.id}" with a "public" field that is not an object.`)
  if (result.site !== undefined && (typeof result.site !== 'object' || result.site === null || Array.isArray(result.site)))
    throw new TypeError(`[nuxt-tenancy] The tenant resolver returned tenant "${result.id}" with a "site" field that is not an object.`)
  // Cached tenants are shared by all requests to a host, so each is a frozen
  // copy that no request can change.
  return deepFreeze(structuredClone({ ...result, public: { ...result.public } }) as Tenant)
}
