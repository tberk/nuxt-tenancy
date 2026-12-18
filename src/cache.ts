/**
 * Build-time checks for Nitro route caches. The server selects each cache
 * key after admission, from the owner or state of the request. These checks
 * keep the rules to the modes verified on each builder and add the request
 * headers a cached render still needs.
 */

import { TenancyConfigError } from './runtime/shared'

/** The parts of a Nitro route rule this module reads or changes. */
export interface CacheableRouteRule {
  cache?: false | { varies?: string[], [key: string]: unknown }
  swr?: boolean | number
  isr?: unknown
  headers?: Record<string, string>
  [key: string]: unknown
}

export interface CacheRuleOptions {
  nitroVersion: 2 | 3
  /**
   * Request headers the host and scheme are read from, in lowercase. A cached
   * render keeps only the headers in `cache.varies`.
   */
  headers: string[]
  /** Variants inherited from other rules that apply to this cache. */
  inheritedVary?: (path: string) => string[]
}

const CACHE_OPTIONS = ['maxAge', 'swr', 'varies', 'allowQuery']
// Visitor credentials never select a shared response. Validators are
// ignored on partitioned routes, and Range bypasses the cache.
const PRIVATE_HEADERS = ['cookie', 'set-cookie', 'authorization', 'proxy-authorization', 'range', 'if-none-match', 'if-modified-since']
// Nuxt's v3 builder adds this rule itself when a cache rule covers islands.
const ISLAND_ROUTE = '/__nuxt_island/**'
const TOKEN = /^[\w!#$%&'*+.^`|~-]+$/

/** Does the rule turn on Nitro's route cache? */
export function isCached(rule: CacheableRouteRule | undefined): boolean {
  if (!rule || rule.cache === false)
    return false
  if (rule.cache && typeof rule.cache === 'object')
    return true
  // Only a truthy `swr` caches on Nitro v2. Creating a `cache` object for
  // `swr: 0` would turn caching on there, so that rule is rejected instead.
  return !!rule.swr
}

/** The names in a rule's `Vary` response header, in lowercase. */
export function getVaryNames(rule: CacheableRouteRule | undefined): string[] {
  const names: string[] = []
  for (const [name, value] of Object.entries(rule?.headers ?? {})) {
    if (name.toLowerCase() === 'vary')
      names.push(...String(value).split(',').map(part => part.trim().toLowerCase()).filter(Boolean))
  }
  return names
}

function checkVariant(path: string, name: unknown, source: string): string {
  if (typeof name !== 'string' || name === '*' || !TOKEN.test(name))
    throw new TenancyConfigError(`Unsupported ${source} "${String(name)}" at "${path}". Name the request headers the response depends on.`)
  const header = name.toLowerCase()
  if (PRIVATE_HEADERS.includes(header))
    throw new TenancyConfigError(`Unsupported ${source} "${name}" at "${path}". Route caches hold public responses only. Keep visitor-specific routes uncached.`)
  return header
}

function hasBlockingLifetime(cache: CacheableRouteRule['cache']): boolean {
  return !!cache && cache.swr === false && Number.isInteger(cache.maxAge) && Number(cache.maxAge) > 0
}

/**
 * Check one rule against the cache modes verified for the builder: an
 * explicit blocking cache on both, and numeric `swr` on Nitro v2. Returns
 * whether the rule caches.
 */
function checkCacheRule(path: string, rule: CacheableRouteRule, options: CacheRuleOptions, root: CacheableRouteRule | undefined): boolean {
  if (rule.isr !== undefined && rule.isr !== false)
    throw new TenancyConfigError(`Remove "isr" from the route rule at "${path}". A platform cache answers before tenancy can check the host. Use Nitro's "cache" on a Node server instead.`)
  const { swr } = rule
  const cache = rule.cache && typeof rule.cache === 'object' ? rule.cache : undefined
  if (rule.cache !== undefined && rule.cache !== false && (!cache || Array.isArray(cache)))
    throw new TenancyConfigError(`Unsupported "cache" at "${path}". Use "cache: { maxAge, swr: false }" or false.`)
  if (options.nitroVersion === 3 && (swr || cache?.swr))
    throw new TenancyConfigError(`Unsupported "swr" at "${path}". Nitro v3 can pair a refreshed response with stale headers. Use "cache: { maxAge, swr: false }".`)
  if (swr !== undefined && swr !== false && (typeof swr !== 'number' || !Number.isInteger(swr) || swr <= 0))
    throw new TenancyConfigError(`Unsupported "swr" at "${path}". Use a whole number of seconds above zero.`)
  if (!isCached(rule))
    return false

  for (const key of ['redirect', 'proxy', 'prerender']) {
    if (rule[key])
      throw new TenancyConfigError(`Unsupported cache at "${path}". Remove "${key}" or the cache from this rule.`)
  }
  for (const [key, value] of Object.entries(cache ?? {})) {
    // Both builders key the whole query. Nuxt's v3 builder states it.
    if (!CACHE_OPTIONS.includes(key) || (key === 'allowQuery' && value !== true))
      throw new TenancyConfigError(`Unsupported "cache.${key}" at "${path}". Tenancy selects the cache key. Use only "maxAge", "swr" and "varies".`)
  }
  if (cache?.varies !== undefined && !Array.isArray(cache.varies))
    throw new TenancyConfigError(`Unsupported "cache.varies" at "${path}". List request header names.`)
  for (const name of cache?.varies ?? [])
    checkVariant(path, name, 'cache variant')

  if (swr) {
    // V2 writes both fields when normalizing numeric SWR. Accept that exact
    // result on later passes, but don't let Nitro overwrite a conflict.
    if ((cache?.maxAge !== undefined || cache?.swr !== undefined) && (cache.maxAge !== swr || cache.swr !== true))
      throw new TenancyConfigError(`Conflicting cache settings at "${path}". Use numeric "swr" without "cache.maxAge" or "cache.swr".`)
    return true
  }
  // Only /** can supply the lifetime of Nuxt's generated island rule.
  // Nuxt adds allowQuery even to an otherwise empty user-authored cache.
  const inherited = options.nitroVersion === 3 && path === ISLAND_ROUTE && cache?.allowQuery === true
    && cache.maxAge === undefined && cache.swr === undefined && hasBlockingLifetime(root?.cache)
  if (!inherited && !hasBlockingLifetime(cache))
    throw new TenancyConfigError(`Set a "maxAge" above zero and "swr: false" in the cache rule at "${path}".${options.nitroVersion === 2 ? ' Or use a numeric "swr".' : ''}`)
  return true
}

/**
 * Check every rule, in place, and give each cached rule the request headers
 * its render needs: those the host and scheme are read from, and every
 * request header named in a `Vary` response header of the route. Returns the
 * cached routes.
 */
export function prepareCacheRules(routeRules: Record<string, CacheableRouteRule | undefined>, options: CacheRuleOptions): string[] {
  const cached: string[] = []
  for (const [path, rule] of Object.entries(routeRules)) {
    if (!rule)
      continue
    if (!checkCacheRule(path, rule, options, routeRules['/**']))
      continue

    const cache = typeof rule.cache === 'object' ? rule.cache : {}
    // Both Nitro versions turn `swr` into a `cache` object and keep one that
    // is already there, so `swr: 60` with this `cache` caches as before.
    let varies = Array.isArray(cache.varies) ? [...cache.varies] : []
    for (const name of [...options.headers, ...getVaryNames(rule), ...options.inheritedVary?.(path) ?? []]) {
      if (!varies.some(value => value.toLowerCase() === name))
        varies = [...varies, checkVariant(path, name, 'Vary')]
    }
    rule.cache = { ...cache, varies }
    cached.push(path)
  }
  return cached
}

/** Reject Nitro cache defaults that change how every cached route is keyed. */
export function checkCacheDefaults(defaults: unknown): void {
  for (const [name, value] of Object.entries(defaults ?? {})) {
    if (name !== 'allowQuery' || value !== true)
      throw new TenancyConfigError(`Unsupported Nitro option "cache.defaults.${name}". Set cache options on each route rule.`)
  }
}

/** The virtual module that holds the build-time config of `@nuxtjs/sitemap`. */
export const SITEMAP_STATIC_CONFIG = '#sitemap-virtual/static-config.mjs'
const SITEMAP_STATIC_PREFIX = 'export default '

/**
 * Turn off the cache in the build-time config of `@nuxtjs/sitemap`, given the
 * source of its virtual module. Returns `null` when the source is not what
 * the module is known to write, so the caller can warn instead, and the
 * source itself when the app already turned the cache off.
 */
export function disableSitemapStaticCache(source: unknown): string | null {
  if (typeof source !== 'string' || !source.startsWith(SITEMAP_STATIC_PREFIX))
    return null
  try {
    const config = JSON.parse(source.slice(SITEMAP_STATIC_PREFIX.length))
    if (typeof config !== 'object' || config === null || Array.isArray(config))
      return null
    // Already off. Sitemap treats only false as disabled in every mode.
    if (config.cacheMaxAgeSeconds === false)
      return source
    return SITEMAP_STATIC_PREFIX + JSON.stringify({ ...config, cacheMaxAgeSeconds: 0 })
  }
  catch {
    return null
  }
}
