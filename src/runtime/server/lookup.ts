import { isPlainObject } from '../shared/directory'
import { normalizeTenant, resolveOptions, TenancyConfigError } from '../shared/options'
import { normalizeHost, parseAuthority } from '../shared/host'
import { deepFreeze, matchDirectory } from '../shared/resolve'
import type { HostMatch } from '../shared/resolve'
import type { BareTenantId, LookupTenantInput, ResolvedTenancyOptions, Tenant, TenantAddress } from '../shared/types'

/** One host's owner, or an explicit miss. A lookup can name a single primary. */
export type TenantLookupResult = BareTenantId | LookupTenantInput | null

/** How the resolver's answers are cached in memory, per server instance. */
export interface TenantResolverCacheOptions {
  /**
   * The most hosts kept with a tenant, and as many without one. When full,
   * the host used longest ago is dropped first, so a flood of unknown hosts
   * cannot grow the cache or push out a tenant.
   *
   * Set to `0` to disable storage, in-flight sharing and the pending limit.
   * To keep sharing and the limit without storing answers, set both
   * `maxAge` and `unknownMaxAge` to `0` instead.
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
   * How long an explicit miss is kept, in seconds from resolution.
   *
   * @default 10
   */
  unknownMaxAge?: number
  /**
   * Maximum concurrent resolver calls on this instance. At capacity, only
   * cached answers and calls already in progress are available.
   *
   * @default 1000
   */
  maxPending?: number
}

/** Which cached answers `invalidateTenantLookup()` drops. */
export type TenantCacheTarget = { id: string, host?: never } | { host: string, id?: never }

function normalizeTarget(target: TenantCacheTarget): TenantCacheTarget {
  if (typeof target === 'object' && target !== null) {
    if ('path' in target)
      throw new TypeError('[nuxt-tenancy] Remove "path" from invalidateTenantLookup(). Lookups are keyed by host only.')
    const { id, host } = target
    if (typeof id === 'string' && id && id.trim() === id && host === undefined)
      return { id }
    if (typeof host === 'string' && id === undefined) {
      const normalized = normalizeHost(host)
      if (!normalized)
        throw new TypeError(`[nuxt-tenancy] invalidateTenantLookup() got "${host}", which is not a host.`)
      return { host: normalized }
    }
  }
  throw new TypeError('[nuxt-tenancy] invalidateTenantLookup() takes { id } or { host }.')
}

/** The resolver in `server/tenancy.ts`, as `defineTenantResolver()` takes it. */
export interface TenantResolverDefinition {
  /** Return the owner of this host alone, or null for a verified miss. */
  resolve: (address: HostMatch) => TenantLookupResult | Promise<TenantLookupResult>
  /** Opt into local caching and concurrent sharing with an object. Both are off by default. */
  cache?: TenantResolverCacheOptions | false
}

/**
 * Define the resolver for `server/tenancy.ts`. Takes the `resolve` function
 * alone, or an object with `resolve` and `cache` options.
 *
 * @example
 * ```ts
 * // server/tenancy.ts
 * export default defineTenantResolver(async ({ host }) => {
 *   const row = await db.tenants.findByVerifiedHost(host)
 *   return row ? { id: row.id, public: { name: row.name }, private: { plan: row.plan } } : null
 * })
 * ```
 */
export function defineTenantResolver(definition: TenantResolverDefinition | TenantResolverDefinition['resolve']): TenantResolverDefinition {
  return typeof definition === 'function' ? { resolve: definition } : definition
}

/** How this instance handled a lookup. */
export type TenantLookupSource = 'memory' | 'shared' | 'resolver' | 'rejected'

/**
 * The numbers of the lookup resolver's cache on this server instance, as
 * `getTenantLookupCacheStats()` returns them.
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
  }
  /** The most answers that each of the two groups of `entries` keeps. `0` with the cache turned off. */
  maxEntries: number
  /** Active resolver calls, including any detached by invalidation. */
  pending: number
  /** Resolver concurrency limit. Zero when reuse is disabled. */
  maxPending: number
  /** How long a tenant is kept, in seconds. */
  maxAge: number
  /** How long a host without a tenant is kept, in seconds. */
  unknownMaxAge: number
  /** The lookups since the server instance started, by where their answer came from. */
  lookups: {
    /** Answered from the in-memory cache. */
    memory: number
    /** Answered by the call of a concurrent lookup for the same host. */
    shared: number
    /** Refused because all pending slots were occupied. */
    rejected: number
    /** Successful calls of the resolver, including explicit misses. */
    resolver: number
    /** Calls of the resolver that threw, or returned what is not a tenant. */
    failed: number
  }
}

export type LookedUpTenant = Readonly<Tenant>

export interface TenantLookup {
  /**
   * The resolver's answer for a normalised host, from the cache when there.
   * `report` is told where the answer came from, before the promise settles.
   */
  lookup: (address: HostMatch, report?: (source: TenantLookupSource) => void) => Promise<LookedUpTenant | null>
  /** An independent read that cannot consume or publish a cached or pending answer. */
  fresh: (address: HostMatch) => Promise<LookedUpTenant | null>
  /**
   * Drop matching answers and detach affected pending calls on this instance.
   */
  invalidate: (target: TenantCacheTarget) => Promise<void>
  /** Drop every cached answer on this instance. */
  clear: () => Promise<void>
  /** The number of hosts in the cache. */
  readonly size: number
  /** The cache's numbers, as a copy. */
  stats: () => TenantCacheStats
}

export interface TenantLookupOptions {
  directory?: ResolvedTenancyOptions
  /** The clock, in milliseconds. For tests. */
  now?: () => number
}

type ResolvedCacheOptions = Required<TenantResolverCacheOptions>

const DEFAULT_CACHE: ResolvedCacheOptions = {
  maxEntries: 1000,
  maxPending: 1000,
  maxAge: 60,
  unknownMaxAge: 10,
}

const DISABLED_CACHE: ResolvedCacheOptions = {
  maxEntries: 0,
  maxPending: 0,
  maxAge: 0,
  unknownMaxAge: 0,
}

interface Entry {
  value: LookedUpTenant | null
  expires: number
}

/** One instance per effective directory. Only an explicit cache shares work. */
export function createTenantLookup(input: unknown, options: TenantLookupOptions = {}): TenantLookup {
  const definition = toDefinition(input)
  const cache = resolveCacheOptions(definition.cache)
  const enabled = cache.maxEntries > 0
  const now = options.now ?? Date.now

  const directory = options.directory ?? resolveOptions()
  const found = new Map<string, Entry>()
  const missed = new Map<string, Entry>()
  const pending = new Map<string, Promise<LookedUpTenant | null>>()
  const lookups: TenantCacheStats['lookups'] = { memory: 0, shared: 0, resolver: 0, failed: 0, rejected: 0 }
  // Invalidated calls still occupy a slot until the resolver settles.
  let active = 0

  // A Map iterates in insertion order. Re-inserting an entry on every hit
  // keeps the least recently used key first, which is the one evicted.
  function read(key: string): Entry | undefined {
    for (const entries of [found, missed]) {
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

  function write(key: string, value: LookedUpTenant | null): void {
    const maxAge = value === null ? cache.unknownMaxAge : cache.maxAge
    if (maxAge === 0)
      return
    const entries = value === null ? missed : found
    if (entries.size >= cache.maxEntries)
      entries.delete(entries.keys().next().value!)
    entries.set(key, { value, expires: now() + maxAge * 1000 })
  }

  function run(address: HostMatch, reuse: boolean, report?: (source: TenantLookupSource) => void): Promise<LookedUpTenant | null> {
    const key = address.host
    if (reuse) {
      const entry = read(key)
      if (entry) {
        lookups.memory++
        if (import.meta.dev)
          report?.('memory')
        return Promise.resolve(entry.value)
      }

      const shared = pending.get(key)
      if (shared) {
        lookups.shared++
        if (import.meta.dev)
          report?.('shared')
        return shared
      }
    }
    if (enabled && active >= cache.maxPending) {
      lookups.rejected++
      if (import.meta.dev)
        report?.('rejected')
      return Promise.reject(new Error('[nuxt-tenancy] Tenant lookup concurrency limit reached. Check cache.maxPending.'))
    }

    const input = Object.freeze({ host: key, rootDomain: address.rootDomain, subdomain: address.subdomain })
    active++
    // Register the promise before calling application code, even for a synchronous resolver.
    const current: Promise<LookedUpTenant | null> = Promise.resolve().then(async () => {
      try {
        const value = toTenant(await definition.resolve(input), key, directory)
        lookups.resolver++
        // Only the call still registered for this host may publish its answer.
        if (reuse && pending.get(key) === current)
          write(key, value)
        return value
      }
      catch (error) {
        lookups.failed++
        throw error
      }
      finally {
        active--
        if (reuse && pending.get(key) === current)
          pending.delete(key)
      }
    })
    if (reuse)
      pending.set(key, current)
    if (import.meta.dev)
      report?.('resolver')
    return current
  }

  async function invalidate(target: TenantCacheTarget): Promise<void> {
    const { id, host } = normalizeTarget(target)
    if (id !== undefined) {
      // Any still-unresolved host might belong to this ID.
      pending.clear()
      for (const [key, entry] of found) {
        if (entry.value?.id === id)
          found.delete(key)
      }
    }
    else {
      pending.delete(host)
      found.delete(host)
      missed.delete(host)
    }
  }

  async function clear(): Promise<void> {
    pending.clear()
    found.clear()
    missed.clear()
  }

  return {
    lookup: (address, report) => run(address, enabled, report),
    fresh: address => run(address, false),
    invalidate,
    clear,
    get size() {
      return found.size + missed.size
    },
    stats: () => ({
      entries: {
        hosts: found.size,
        unknownHosts: missed.size,
      },
      pending: active,
      ...cache,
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
  if (options === false || options === undefined)
    return DISABLED_CACHE
  if (!isPlainObject(options))
    throw new TenancyConfigError('The "cache" option of the tenant resolver must be an object or false.')
  if ('store' in options)
    throw new TenancyConfigError('Remove "cache.store" from the tenant resolver. Lookup caching is local to this instance.')
  const resolved = { ...DEFAULT_CACHE }
  for (const key of ['maxEntries', 'maxPending', 'maxAge', 'unknownMaxAge'] as const) {
    const value = options[key]
    if (value === undefined)
      continue
    if (key === 'maxEntries' || key === 'maxPending') {
      const minimum = key === 'maxPending' ? 1 : 0
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
        throw new TenancyConfigError(`The "cache.${key}" option must be a safe integer of at least ${minimum}.`)
    }
    else if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new TenancyConfigError(`The "cache.${key}" option of the tenant resolver must be a number of 0 or more. Got "${String(value)}".`)
    }
    resolved[key] = value
  }
  return resolved.maxEntries === 0 ? DISABLED_CACHE : resolved
}

// Validate before writing either cache. A primary describes a destination,
// never a second registration or an instruction to look up another host.
function toTenant(result: unknown, host: string, directory: ResolvedTenancyOptions): LookedUpTenant | null {
  if (result === null)
    return null
  const tenant = normalizeTenant(typeof result === 'string' ? { id: result } : result, 'lookup')
  if (directory.index.byId.has(tenant.id))
    throw new TypeError('[nuxt-tenancy] The resolver returned a configured tenant ID. Keep all addresses of a tenant in one source.')

  if (!tenant.primary)
    return deepFreeze({ ...tenant, primary: { domain: host } })
  if (!availablePrimary(tenant.primary, directory))
    throw new TypeError('[nuxt-tenancy] The resolver returned an unavailable primary. Check every expansion against the configured hosts and roots.')
  return deepFreeze(tenant)
}

/** A relative primary claims the label under every root, even for a link to just one. */
export function availablePrimary(primary: TenantAddress, directory: ResolvedTenancyOptions): boolean {
  const hosts = primary.domain !== undefined
    ? [primary.domain]
    : directory.rootDomains.map(root => `${primary.subdomain}.${root}`)
  return hosts.length > 0 && hosts.every(name => parseAuthority(name)?.host === name && matchDirectory(name, directory).state === 'unknown')
}
