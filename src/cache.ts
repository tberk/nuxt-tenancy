/**
 * Build-time handling of Nitro route rules, so that cached routes never share
 * a response between tenants.
 *
 * Nitro v2 keys route caches by path alone and keeps only the headers listed
 * in `varies` on the request a cached route renders with. Nitro v3 keys by
 * origin, but treats `host` in `varies` the same way, so one setting covers
 * both versions.
 */

import { TenancyConfigError } from './runtime/shared'
import type { TenancyCacheOptions } from './runtime/shared'

/** Validate the `cache` option and fill in its defaults. */
export function resolveCacheOptions(options: TenancyCacheOptions | undefined): Required<TenancyCacheOptions> {
  if (options !== undefined && (typeof options !== 'object' || options === null || Array.isArray(options)))
    throw new TenancyConfigError('"cache" must be an object.')
  const varyByHost = options?.varyByHost ?? true
  if (typeof varyByHost !== 'boolean')
    throw new TenancyConfigError(`"cache.varyByHost" must be true or false. Got "${String(varyByHost)}".`)
  return { varyByHost }
}

/** The parts of a Nitro route rule this module reads or changes. */
export interface CacheableRouteRule {
  cache?: false | { varies?: string[], [key: string]: unknown }
  swr?: boolean | number
  isr?: unknown
  headers?: Record<string, string>
  [key: string]: unknown
}

export interface VaryCacheRulesOptions {
  /**
   * Request headers the tenant is resolved from, lowercase, as
   * `getResolutionHeaders()` returns them.
   *
   * @default ['host']
   */
  headers?: string[]
  /**
   * Also add the headers to the `Vary` response header. Nitro v3 does this
   * itself for every header in `varies`; Nitro v2 does not.
   */
  varyHeader: boolean
  /**
   * Headers to leave out of the `Vary` response header: those the server sets
   * on the request itself, which no cache in front of it can vary by.
   */
  internalHeaders?: string[]
}

export interface VaryCacheRulesResult {
  /** Routes whose cache now varies by host. */
  varied: string[]
  /** Routes with an `isr` rule, which a hosting platform caches outside Nitro. */
  isr: string[]
}

const HOST = 'host'

/**
 * Add the headers the tenant is resolved from, `host` by default, to
 * `cache.varies` of every route rule that caches, in place, so each tenant
 * gets its own cache entry. Rules with `cache: false` and rules that do not
 * cache are left alone.
 */
export function varyCacheRulesByHost(routeRules: Record<string, CacheableRouteRule | undefined>, options: VaryCacheRulesOptions): VaryCacheRulesResult {
  const varied: string[] = []
  const isr: string[] = []
  const headers = options.headers ?? [HOST]

  for (const [route, rule] of Object.entries(routeRules)) {
    if (!rule)
      continue
    if (rule.isr !== undefined && rule.isr !== false)
      isr.push(route)
    if (!isCached(rule))
      continue

    const cache = typeof rule.cache === 'object' ? rule.cache : {}
    // Both Nitro versions turn `swr` into a `cache` object and keep one that
    // is already there, so `swr: 60` with this `cache` caches as before.
    let varies = addName(cache.varies, HOST)
    for (const header of headers)
      varies = addName(varies, header)
    rule.cache = { ...cache, varies }
    if (options.varyHeader) {
      for (const header of headers) {
        if (!options.internalHeaders?.includes(header))
          rule.headers = withVary(rule.headers, header)
      }
    }
    varied.push(route)
  }

  return { varied, isr }
}

function isCached(rule: CacheableRouteRule): boolean {
  if (rule.cache === false)
    return false
  if (rule.cache && typeof rule.cache === 'object')
    return true
  // Only a truthy `swr` caches on Nitro v2. Creating a `cache` object for
  // `swr: 0` would turn caching on there, so that rule is left as it is.
  return !!rule.swr
}

function addName(names: unknown, name: string): string[] {
  const list = Array.isArray(names) ? names.filter((value): value is string => typeof value === 'string') : []
  return list.some(value => value.toLowerCase() === name) ? list : [...list, name]
}

function withVary(headers: Record<string, string> | undefined, name: string): Record<string, string> {
  const result = { ...headers }
  const key = Object.keys(result).find(header => header.toLowerCase() === 'vary')
  if (!key) {
    result.vary = name
    return result
  }
  const names = String(result[key]).split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
  if (!names.includes('*') && !names.includes(name))
    result[key] = [String(result[key]).trim(), name].filter(Boolean).join(', ')
  return result
}

/** The virtual module that holds the build-time config of `@nuxtjs/sitemap`. */
export const SITEMAP_STATIC_CONFIG = '#sitemap-virtual/static-config.mjs'
const SITEMAP_STATIC_PREFIX = 'export default '

/**
 * Turn off the cache in the build-time config of `@nuxtjs/sitemap`, given the
 * source of its virtual module. Returns `null` when the source is not what
 * the module is known to write, so the caller can warn instead.
 */
export function disableSitemapStaticCache(source: unknown): string | null {
  if (typeof source !== 'string' || !source.startsWith(SITEMAP_STATIC_PREFIX))
    return null
  try {
    const config = JSON.parse(source.slice(SITEMAP_STATIC_PREFIX.length))
    if (typeof config !== 'object' || config === null || Array.isArray(config))
      return null
    return SITEMAP_STATIC_PREFIX + JSON.stringify({ ...config, cacheMaxAgeSeconds: 0 })
  }
  catch {
    return null
  }
}
