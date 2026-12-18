import { hash } from 'ohash'
// Nitro's storage and cached functions, per Nitro version.
import nitro from '#nuxt-tenancy/nitro'
import { toKeySegment } from '../shared/keys'
import type { Tenant } from '../shared/types'
import type { TenancyEvent } from './context'
import type { TenantCachedFunctionOptions, TenantStorage, TenantStorageValue } from './types'
import { getTenant, requireTenant } from './context'

/** Whether a value is a request event rather than an argument of the app's own. */
function isEvent(value: unknown): value is TenancyEvent {
  return typeof value === 'object' && value !== null && 'context' in value && ('req' in value || 'node' in value)
}

/**
 * The tenant that storage and cached functions are kept apart by: the
 * request's, or without an event the one of `runWithTenant()`. Throws without
 * one, so nothing can be written to keys that all tenants share: a 404, as
 * `requireTenant()` does, for a request without a tenant, and an error for
 * code that has neither a request nor `runWithTenant()`.
 */
function requireStorageTenant(event: TenancyEvent | undefined, caller: string): Readonly<Tenant> {
  if (event)
    return requireTenant(event)
  const tenant = getTenant()
  if (!tenant)
    throw new Error(`[nuxt-tenancy] ${caller} needs a tenant: call it with the request event, or inside runWithTenant().`)
  return tenant
}

/**
 * Nitro's storage at `base`, below a prefix of the tenant's own: keys become
 * `<base>:<tenant id>:<key>`, so tenants never read or write each other's
 * keys, and `getKeys()` and `clear()` stay within the tenant. Choose a fixed
 * base. The module encodes the case-sensitive ID as one segment.
 *
 * Takes the request event, or inside `runWithTenant()` the base alone. Throws
 * when there is no tenant.
 *
 * @example
 * ```ts
 * const storage = useTenantStorage(event, 'data')
 * await storage.setItem('settings', settings) // data:acme:settings
 * ```
 */
export function useTenantStorage<T extends TenantStorageValue = TenantStorageValue>(event: TenancyEvent, base: string): TenantStorage<T>
export function useTenantStorage<T extends TenantStorageValue = TenantStorageValue>(base: string): TenantStorage<T>
export function useTenantStorage(...args: [TenancyEvent, string] | [string]): TenantStorage {
  const [event, base] = args.length === 2 ? args : [undefined, args[0]]
  const storage = nitro.useStorage(getTenantBase(event, base, 'useTenantStorage()'))
  const getKeys = async (prefix?: string) => storage.getKeys(prefix === undefined ? undefined : relativeKey(prefix))
  const removeItem = async (key: string) => storage.removeItem(relativeKey(key), { removeMeta: true })

  // Only expose scoped operations. A prefixed Nitro store also has methods
  // for managing mounts and observing the entire underlying store.
  return {
    hasItem: async key => storage.hasItem(relativeKey(key)),
    getItem: async key => storage.getItem(relativeKey(key)),
    setItem: async (key, value, options) => storage.setItem(relativeKey(key), value, options),
    getMeta: async key => storage.getMeta(relativeKey(key)),
    removeItem,
    getKeys,
    async clear(prefix) {
      // Nitro clears whole mounts. A tenant prefix is only part of a mount.
      const keys = await getKeys(prefix)
      await Promise.all(keys.map(removeItem))
    },
  }
}

/** The storage base of the tenant's keys below `base`: `<base>:<tenant id>`. */
function getTenantBase(event: TenancyEvent | undefined, base: unknown, caller: string): string {
  const tenant = requireStorageTenant(event, caller)
  return `${storageNamespace(base, `${caller} "base"`)}:${toKeySegment(tenant.id)}`
}

function storageNamespace(value: unknown, label: string): string {
  // A query would truncate the key before the tenant segment.
  const normalized = typeof value === 'string' && !value.includes('?') ? normalizeKey(value, label) : ''
  if (!normalized.trim())
    throw new TypeError(`[nuxt-tenancy] ${label} must be a nonempty string without a query.`)
  return normalized
}

/** A storage key as Nitro's storage (unstorage) writes it: `:` between its parts, and no query. */
function normalizeKey(key: string, label = 'Storage keys'): string {
  const normalized = (key.split('?')[0] ?? '').replace(/[/\\]/g, ':').replace(/:+/g, ':').replace(/^:|:$/g, '')
  if (normalized.split(':').some(part => part === '.' || part === '..'))
    throw new TypeError(`[nuxt-tenancy] ${label} cannot contain "." or ".." segments.`)
  return normalized
}

function relativeKey(key: string): string {
  const relative = typeof key === 'string' ? normalizeKey(key) : ''
  // unstorage hides keys ending in $ from listings and uses them for metadata.
  if (!relative || relative.endsWith('$'))
    throw new TypeError('[nuxt-tenancy] Tenant storage needs a nonempty key that does not end in "$".')
  return relative
}

/**
 * The key in Nitro's storage under which `useTenantStorage(event, base)`
 * keeps `key` for the tenant: `<base>:<tenant id>:<key>`, with the tenant id
 * encoded when it has to be. For code that writes a tenant's item without
 * tenant storage, such as a row written in a database transaction of the
 * app's own, so the key is never built by hand.
 *
 * Takes the request event, or inside `runWithTenant()` the base and key
 * alone. Throws when there is no tenant.
 *
 * @example
 * ```ts
 * tenantStorageKey(event, 'data', 'settings') // data:acme:settings
 * ```
 */
export function tenantStorageKey(event: TenancyEvent, base: string, key: string): string
export function tenantStorageKey(base: string, key: string): string
export function tenantStorageKey(...args: [TenancyEvent, string, string] | [string, string]): string {
  const [event, base, key] = args.length === 3 ? args : [undefined, args[0], args[1]]
  const prefix = getTenantBase(event, base, 'tenantStorageKey()')
  return `${prefix}:${relativeKey(key)}`
}

/**
 * Define a cached function, like Nitro's `defineCachedFunction()`, whose
 * cache is kept apart per tenant: the tenant id goes first in every cache key,
 * before the key from `getKey`. The tenant is the one of the event when the
 * first argument is a request event, or else the one of `runWithTenant()`.
 * A call without a tenant throws, so no value is cached for all tenants.
 *
 * @example
 * ```ts
 * import type { RequestEvent } from 'nuxt/server'
 *
 * export const getPlans = defineTenantCachedFunction(
 *   async (event: RequestEvent) => db.plans.list(requireTenant(event).id),
 *   { maxAge: 60, name: 'plans' },
 * )
 * ```
 */
export function defineTenantCachedFunction<T, A extends unknown[]>(fn: (...args: A) => T | Promise<T>, options: TenantCachedFunctionOptions<A> = {}): (...args: A) => Promise<T> {
  const { getKey, shouldBypassCache, ...rest } = options
  // An explicit undefined overrides Nitro v2's safe default with the raw fn.name.
  if (rest.name === undefined)
    delete rest.name
  for (const field of ['base', 'group', 'name']) {
    if (rest[field] !== undefined)
      storageNamespace(rest[field], `defineTenantCachedFunction() "${field}"`)
  }

  const tenantFor = (first: unknown) => requireStorageTenant(isEvent(first) ? first : undefined, 'A tenant cached function')
  return nitro.defineCachedFunction(fn, {
    ...rest,
    // Both builders can run the body before getKey when bypassing the cache.
    shouldBypassCache: (...args: A) => {
      tenantFor(args[0])
      return shouldBypassCache?.(...args) ?? false
    },
    getKey: async (...args: A) => {
      const tenant = tenantFor(args[0])
      const id = toKeySegment(tenant.id)
      if (!getKey)
        return `${id}:${getDefaultKey(args)}`
      const key = await getKey(...args)
      if (typeof key !== 'string')
        throw new TypeError('[nuxt-tenancy] defineTenantCachedFunction() getKey must return a string or a promise of one.')
      return `${id}:${toKeySegment(key)}`
    },
  })
}

function getDefaultKey(args: unknown[]): string {
  const rest = isEvent(args[0]) ? args.slice(1) : args
  return rest.length ? hash(rest) : '_'
}
