import type { RequestEvent } from 'nuxt/schema'
import { TenancyConfigError } from '../shared/options'
import { isValidLabel, normalizeHost } from '../shared/host'
import { toKeySegment } from '../shared/keys'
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
  /**
   * A store shared by the server's instances, such as a Nitro storage mount
   * (`useStorage('tenancy')`) backed by Redis or a KV store, or a function
   * that returns one. Tenants the resolver found are kept there for `maxAge`
   * and read on a miss of the in-memory cache, before the resolver is called.
   * Hosts without a tenant stay in memory only, so a flood of unknown hosts
   * cannot fill the store. A store that fails is logged and skipped.
   *
   * The cache's keys are all below `nuxt-tenancy:`. `clearTenantCache()`
   * makes every entry stale and, when the store has `getKeys()`, as Nitro
   * storage does, removes them, leaving any other key alone.
   */
  store?: TenantCacheStore | (() => TenantCacheStore)
}

/**
 * The part of a Nitro (unstorage) storage that the resolver cache uses. Any
 * object with these methods works.
 */
export interface TenantCacheStore {
  getItem: (key: string) => unknown
  setItem(key: string, value: unknown, options?: { ttl?: number }): unknown
  removeItem: (key: string) => unknown
  /** Lists keys below a base, so that `clearTenantCache()` can remove the module's keys. */
  getKeys?: (base: string) => unknown
}

/** Which cached answers `invalidateTenant()` drops. */
export type TenantCacheTarget
  = | {
    /** A tenant id: every host and path that resolved to it. */
    id: string
    host?: never
    path?: never
  }
  | {
    /**
     * A host, such as a custom domain that moved or was removed. Without
     * `path`, the answers for paths on the host are dropped too.
     */
    host: string
    /** A first path segment on the host, for a tenant in the path. */
    path?: string
    id?: never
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

/**
 * Where the answer of a lookup came from: the in-memory cache, the call of a
 * concurrent lookup for the same host, the cache's `store`, or a call of the
 * resolver.
 */
export type TenantLookupSource = 'memory' | 'shared' | 'store' | 'resolver'

/**
 * The numbers of the lookup resolver's cache on this server instance, as
 * `getTenantCacheStats()` returns them.
 */
export interface TenantCacheStats {
  /**
   * The answers kept in memory now. An answer that has expired counts until
   * it is asked for again or pushed out.
   */
  entries: {
    /** Hosts with a tenant. */
    hosts: number
    /** Hosts without a tenant. */
    unknownHosts: number
    /** Path segments with a tenant, which the `path` resolver asked about. */
    paths: number
    /** Path segments without a tenant. */
    unknownPaths: number
  }
  /** The most answers that each of the four groups of `entries` keeps. `0` with the cache turned off. */
  maxEntries: number
  /** How long a tenant is kept, in seconds. */
  maxAge: number
  /** How long a host or path without a tenant is kept, in seconds. */
  unknownMaxAge: number
  /** The lookups since the server instance started, by where their answer came from. */
  lookups: {
    /** Answered from the in-memory cache. */
    memory: number
    /** Answered by the call of a concurrent lookup for the same host or path. */
    shared: number
    /** Answered from the cache's `store`. */
    store: number
    /** Answered by a call of the resolver. */
    resolver: number
    /** Calls of the resolver that threw, or returned what is not a tenant. */
    failed: number
  }
}

/** A tenant from the resolver: an id to look up in `tenants`, or the tenant itself. */
export type LookedUpTenant = string | Readonly<Tenant>

export interface TenantLookup {
  /**
   * The resolver's answer for a normalised host, from the cache when there.
   * `report` is told where the answer came from, before the promise settles.
   */
  lookup: (host: string, event: RequestEvent, match?: HostMatch, report?: (source: TenantLookupSource) => void) => Promise<LookedUpTenant | null>
  /**
   * Drop cached answers, in memory and in the store. Lookups that started
   * before are not cached, and later requests do not join them.
   */
  invalidate: (target: TenantCacheTarget) => Promise<void>
  /** Drop every cached answer, in memory and in the store. */
  clear: () => Promise<void>
  /** The number of hosts, and paths on hosts, in the cache. */
  readonly size: number
  /** The cache's numbers, as a copy. */
  stats: () => TenantCacheStats
}

export interface TenantLookupOptions {
  /** The clock, in milliseconds. For tests. */
  now?: () => number
}

type ResolvedCacheOptions = Required<Omit<TenantResolverCacheOptions, 'store'>> & Pick<TenantResolverCacheOptions, 'store'>

const DEFAULT_CACHE: ResolvedCacheOptions = {
  maxEntries: 1000,
  maxAge: 60,
  unknownMaxAge: 10,
}

// The cache's keys in the store, all below `nuxt-tenancy:`. One per host or
// path holds the tenant the resolver gave for it. Invalidations leave their
// time at keys of their own, which lookups never write: an entry counts only
// when its lookup started after every invalidation that covers it, so an
// answer that may be stale never counts, whenever it lands in the store.
const STORE_PREFIX = 'nuxt-tenancy'
const storeKeys = {
  host: (host: string) => `${STORE_PREFIX}:hosts:${toKeySegment(host)}`,
  path: (host: string, path: string) => `${STORE_PREFIX}:paths:${toKeySegment(host)}:${toKeySegment(path)}`,
  invalidated: {
    all: `${STORE_PREFIX}:invalidated:all`,
    tenant: (id: string) => `${STORE_PREFIX}:invalidated:tenants:${toKeySegment(id)}`,
    host: (host: string) => `${STORE_PREFIX}:invalidated:hosts:${toKeySegment(host)}`,
    // Every path on a host, as invalidating a host without a path drops.
    paths: (host: string) => `${STORE_PREFIX}:invalidated:paths:${toKeySegment(host)}`,
    path: (host: string, path: string) => `${STORE_PREFIX}:invalidated:paths:${toKeySegment(host)}:${toKeySegment(path)}`,
  },
}

/** The bases of the entries, which `clearTenantCache()` removes. */
const STORE_BASES = [`${STORE_PREFIX}:hosts`, `${STORE_PREFIX}:paths`] as const

/** What the store holds per host or path: the tenant, or `null` for a bare id. */
interface StoredEntry {
  id: string
  tenant: Tenant | null
  /** When the lookup that found it started. */
  started: number
  expires: number
}

/** What an invalidation leaves in the store: when it happened. */
interface StoredInvalidation {
  invalidated: number
  expires: number
}

/** When an invalidation happened, if one did that has not expired. */
function getInvalidated(value: unknown, now: number): number | undefined {
  const record = value as Partial<StoredInvalidation> | null
  return record && typeof record.invalidated === 'number' && typeof record.expires === 'number' && record.expires > now
    ? record.invalidated
    : undefined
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
  const lookups: TenantCacheStats['lookups'] = { memory: 0, shared: 0, store: 0, resolver: 0, failed: 0 }
  // Counts invalidations. A lookup that started before one keeps its answer
  // out of the cache, as it may be stale.
  let epoch = 0

  // The latest invalidation's writes to the store.
  let invalidating: Promise<unknown> = Promise.resolve()
  let resolvedStore: TenantCacheStore | null | undefined
  function getStore(): TenantCacheStore | null {
    if (resolvedStore === undefined) {
      const store = typeof cache.store === 'function' ? cache.store() : cache.store
      resolvedStore = cache.maxEntries > 0 && cache.maxAge > 0 && store ? store : null
    }
    return resolvedStore
  }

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

  function write(group: ReturnType<typeof createGroup>, key: string, value: LookedUpTenant | null, expires?: number): void {
    group.found.delete(key)
    group.missed.delete(key)
    const maxAge = value === null ? cache.unknownMaxAge : cache.maxAge
    if (maxAge <= 0 || cache.maxEntries <= 0)
      return
    const entries = value === null ? group.missed : group.found
    while (entries.size >= cache.maxEntries)
      entries.delete(entries.keys().next().value!)
    entries.set(key, { value, expires: Math.min(expires ?? Infinity, now() + maxAge * 1000) })
  }

  /** A tenant from the store, or `undefined` when it has none that is valid. */
  async function readStore(store: TenantCacheStore, key: string, host: string, path: string | null): Promise<{ value: LookedUpTenant, expires: number } | undefined> {
    const entry = await store.getItem(key) as Partial<StoredEntry> | null
    if (!entry || typeof entry.id !== 'string' || typeof entry.started !== 'number' || typeof entry.expires !== 'number' || entry.expires <= now() || entry.tenant === undefined)
      return undefined
    // An invalidation after the lookup started may have been made because the
    // answer changed, also when it was written to the store after it.
    const records = [storeKeys.invalidated.all, storeKeys.invalidated.tenant(entry.id)]
    records.push(...(path ? [storeKeys.invalidated.paths(host), storeKeys.invalidated.path(host, path)] : [storeKeys.invalidated.host(host)]))
    const invalidations = await Promise.all(records.map(record => store.getItem(record)))
    if (invalidations.some(record => (getInvalidated(record, now()) ?? -Infinity) >= entry.started!))
      return undefined
    // The store is outside this process, so its data is checked like the
    // resolver's own answer, and must be the tenant the entry names.
    const value = toTenant(entry.tenant ?? entry.id)
    if (value === null || (typeof value === 'string' ? value : value.id) !== entry.id)
      return undefined
    return { value, expires: entry.expires }
  }

  function writeStore(store: TenantCacheStore, key: string, value: LookedUpTenant, started: number): void {
    const id = typeof value === 'string' ? value : value.id
    // Its age counts from the start of the lookup, so it never outlives the
    // invalidations that came after the start, which are kept for `maxAge`.
    const entry: StoredEntry = { id, tenant: typeof value === 'string' ? null : value, started, expires: started + cache.maxAge * 1000 }
    // Not awaited: the request has its answer, and a store that is slow or
    // down must not hold it up.
    Promise.resolve()
      .then(() => store.setItem(key, entry, { ttl: Math.ceil(cache.maxAge) }))
      .catch(error => console.error('[nuxt-tenancy] Could not write to the tenant cache store:', error))
  }

  async function resolveFresh(host: string, event: RequestEvent, match: HostMatch, storeKey: string): Promise<{ value: LookedUpTenant | null, expires?: number, stored: boolean }> {
    try {
      const store = getStore()
      // An invalidation of this instance still on its way to the store goes
      // first, so this lookup cannot read what it drops.
      await invalidating
      const stored = store && await readStore(store, storeKey, host, match.path)
      if (stored)
        return { ...stored, stored: true }
    }
    catch (error) {
      console.error('[nuxt-tenancy] Could not read from the tenant cache store:', error)
    }
    const value = toTenant(await definition.resolve(host, event, match))
    return { value, stored: false }
  }

  function lookup(host: string, event: RequestEvent, match: HostMatch = NO_MATCH, report?: (source: TenantLookupSource) => void): Promise<LookedUpTenant | null> {
    const count = (source: TenantLookupSource) => {
      lookups[source]++
      report?.(source)
    }
    // A host has no slash, so a host and a path on it never share a key.
    const key = match.path ? `${host}/${match.path}` : host
    const group = match.path ? groups.path : groups.host
    const entry = read(group, key)
    if (entry) {
      count('memory')
      return Promise.resolve(entry.value)
    }

    let promise = pending.get(key)
    if (promise) {
      count('shared')
    }
    else {
      const started = epoch
      const startedAt = now()
      const storeKey = match.path ? storeKeys.path(host, match.path) : storeKeys.host(host)
      const current: Promise<LookedUpTenant | null> = Promise.resolve()
        .then(() => resolveFresh(host, event, match, storeKey))
        .then(
          ({ value, expires, stored }) => {
            count(stored ? 'store' : 'resolver')
            if (pending.get(key) === current)
              pending.delete(key)
            if (epoch === started) {
              write(group, key, value, expires)
              const store = value !== null && !stored ? resolvedStore : null
              if (store && value !== null)
                writeStore(store, storeKey, value, startedAt)
            }
            return value
          },
          (error: unknown) => {
            lookups.failed++
            report?.('resolver')
            if (pending.get(key) === current)
              pending.delete(key)
            throw error
          },
        )
      promise = current
      pending.set(key, promise)
    }
    return promise
  }

  function forget(predicate: (key: string, entry: Entry, isPath: boolean) => boolean): void {
    for (const [isPath, group] of [[false, groups.host], [true, groups.path]] as const) {
      for (const entries of [group.found, group.missed]) {
        for (const [key, entry] of entries) {
          if (predicate(key, entry, isPath))
            entries.delete(key)
        }
      }
    }
  }

  async function invalidate(target: TenantCacheTarget): Promise<void> {
    epoch++
    pending.clear()
    const records: string[] = []
    if (typeof target?.id === 'string') {
      const id = target.id
      forget((_key, entry) => entry.value !== null && (typeof entry.value === 'string' ? entry.value : entry.value.id) === id)
      records.push(storeKeys.invalidated.tenant(id))
    }
    else if (typeof target?.host === 'string') {
      const host = normalizeHost(target.host)
      if (!host)
        throw new TypeError(`[nuxt-tenancy] invalidateTenant() got "${target.host}", which is not a host.`)
      // Path segments resolve only in lowercase, so `Acme` names `acme`.
      const path = target.path ? String(target.path).toLowerCase() : ''
      if (path && !isValidLabel(path))
        throw new TypeError(`[nuxt-tenancy] invalidateTenant() got the path "${target.path}", which is not a first path segment such as "acme".`)
      if (path) {
        forget((key, _entry, isPath) => isPath && key === `${host}/${path}`)
        records.push(storeKeys.invalidated.path(host, path))
      }
      else {
        forget((key, _entry, isPath) => isPath ? key.startsWith(`${host}/`) : key === host)
        records.push(storeKeys.invalidated.host(host), storeKeys.invalidated.paths(host))
      }
    }
    else {
      throw new TypeError('[nuxt-tenancy] invalidateTenant() takes { id } or { host }.')
    }
    const store = getStore()
    if (store)
      await track(writeInvalidations(store, records))
  }

  /** Leave the time of an invalidation in the store, for every instance. */
  function writeInvalidations(store: TenantCacheStore, keys: string[]): Promise<unknown> {
    const record: StoredInvalidation = { invalidated: now(), expires: now() + cache.maxAge * 1000 }
    return Promise.all(keys.map(key => store.setItem(key, record, { ttl: Math.ceil(cache.maxAge) })))
  }

  /** Make lookups wait for an invalidation to reach the store, failed or not. */
  function track(promise: Promise<unknown>): Promise<unknown> {
    const previous = invalidating
    invalidating = Promise.allSettled([previous, promise])
    return promise
  }

  async function clear(): Promise<void> {
    epoch++
    pending.clear()
    forget(() => true)
    // The time of the clear makes every entry before it stale, also those
    // other instances are still writing, and stores without `getKeys()`.
    // The entries are then removed to free the store.
    const store = getStore()
    if (store)
      await track(writeInvalidations(store, [storeKeys.invalidated.all]).then(() => store.getKeys && removeOwnKeys(store)))
  }

  /** Remove the module's keys from the store, and no other. */
  async function removeOwnKeys(store: TenantCacheStore): Promise<void> {
    const lists = await Promise.all(STORE_BASES.map(base => store.getKeys!(base)))
    const keys = lists.flatMap((list, index) => Array.isArray(list)
      ? list.filter((key): key is string => typeof key === 'string' && key.startsWith(`${STORE_BASES[index]}:`))
      : [])
    await Promise.all(keys.map(key => store.removeItem(key)))
  }

  return {
    lookup,
    invalidate,
    clear,
    get size() {
      return groups.host.found.size + groups.host.missed.size + groups.path.found.size + groups.path.missed.size
    },
    stats: () => ({
      entries: {
        hosts: groups.host.found.size,
        unknownHosts: groups.host.missed.size,
        paths: groups.path.found.size,
        unknownPaths: groups.path.missed.size,
      },
      maxEntries: cache.maxEntries,
      maxAge: cache.maxAge,
      unknownMaxAge: cache.unknownMaxAge,
      lookups: { ...lookups },
    }),
  }
}

function toDefinition(input: unknown): TenantResolverDefinition {
  if (typeof input === 'function')
    return { resolve: input as TenantResolverDefinition['resolve'] }
  if (typeof input === 'object' && input !== null && typeof (input as TenantResolverDefinition).resolve === 'function')
    return input as TenantResolverDefinition
  throw new TenancyConfigError('The default export of "server/tenancy" must be a resolver from defineTenantResolver().')
}

function resolveCacheOptions(options: TenantResolverDefinition['cache']): ResolvedCacheOptions {
  if (options === false)
    return { ...DEFAULT_CACHE, maxEntries: 0 }
  if (options === undefined)
    return DEFAULT_CACHE
  if (typeof options !== 'object' || options === null)
    throw new TenancyConfigError('The "cache" option of the tenant resolver must be an object or false.')
  const resolved: ResolvedCacheOptions = { ...DEFAULT_CACHE }
  const store = options.store
  if (store !== undefined && typeof store !== 'function' && !isStore(store))
    throw new TenancyConfigError('The "cache.store" option of the tenant resolver must be a storage with getItem, setItem and removeItem, or a function that returns one.')
  resolved.store = store
  for (const key of ['maxEntries', 'maxAge', 'unknownMaxAge'] as const) {
    const value = options[key]
    if (value === undefined)
      continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
      throw new TenancyConfigError(`The "cache.${key}" option of the tenant resolver must be a number of 0 or more. Got "${String(value)}".`)
    resolved[key] = value
  }
  return resolved
}

function isStore(value: unknown): value is TenantCacheStore {
  const store = value as TenantCacheStore | null
  return typeof store === 'object' && store !== null && typeof store.getItem === 'function' && typeof store.setItem === 'function' && typeof store.removeItem === 'function'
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
