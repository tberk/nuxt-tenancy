import { createError } from 'nuxt/server'
import { hash } from 'ohash'
// Nitro's storage and cached functions, per Nitro version.
import nitro from '#nuxt-tenancy/nitro'
import { toKeySegment } from '../shared/keys'
import type { Tenant } from '../shared/types'
import type { TenancyEvent } from './context'
import type { TenantCachedFunctionOptions, TenantStorage, TenantStorageValue } from './types'
import { getContextTenant } from './tenant-context'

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
  if (event) {
    const tenant = (event.context.tenant as Tenant | null | undefined) ?? null
    if (!tenant)
      throw createError({ status: 404, statusText: 'Tenant Not Found' })
    return tenant
  }
  const tenant = getContextTenant()
  if (!tenant)
    throw new Error(`[nuxt-tenancy] ${caller} needs a tenant: call it with the request event, or inside runWithTenant().`)
  return tenant
}

/**
 * Nitro's storage at `base`, below a prefix of the tenant's own: keys become
 * `<base>:<tenant id>:<key>`, so tenants never read or write each other's
 * keys, and `getKeys()` and `clear()` stay within the tenant. Tenant ids that
 * are not lowercase letters, digits, `.`, `_` and `-` are encoded in the key.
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
  const storage = nitro.useStorage(getTenantBase(event, base, 'useTenantStorage()')) as unknown as TenantStorage
  return { ...storage, clear: base => clearKeys(storage, base) }
}

/** The storage base of the tenant's keys below `base`: `<base>:<tenant id>`. */
function getTenantBase(event: TenancyEvent | undefined, base: unknown, caller: string): string {
  if (typeof base !== 'string' || !base.replace(/[:/\\]/g, ''))
    throw new TypeError(`[nuxt-tenancy] ${caller} needs a storage base, such as "data" or "cache".`)
  const tenant = requireStorageTenant(event, caller)
  return `${base}:${toKeySegment(tenant.id)}`
}

/** A storage key as Nitro's storage (unstorage) writes it: `:` between its parts, and no query. */
function normalizeKey(key: string): string {
  return (key.split('?')[0] ?? '').replace(/[/\\]/g, ':').replace(/:+/g, ':').replace(/^:|:$/g, '')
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
  const rest = typeof key === 'string' ? normalizeKey(key) : ''
  if (!rest)
    throw new TypeError('[nuxt-tenancy] tenantStorageKey() needs a key, such as "settings".')
  return normalizeKey(`${prefix}:${rest}`)
}

/**
 * Remove the tenant's keys, or those below `base`. Storage below a prefix passes
 * `clear()` to the mounts that start below the prefix, and a tenant's prefix
 * is never a mount, so its keys are listed and removed one by one instead.
 */
async function clearKeys(storage: TenantStorage, base?: string): Promise<void> {
  const keys = await storage.getKeys(base)
  await Promise.all(keys.map(key => storage.removeItem(key)))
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
 * export const getPlans = defineTenantCachedFunction(
 *   async (event: H3Event) => db.plans.list(requireTenant(event).id),
 *   { maxAge: 60, name: 'plans' },
 * )
 * ```
 */
export function defineTenantCachedFunction<T, A extends unknown[]>(fn: (...args: A) => T | Promise<T>, options: TenantCachedFunctionOptions<A> = {}): (...args: A) => Promise<T> {
  const { getKey, ...rest } = options
  return nitro.defineCachedFunction(fn, {
    ...rest,
    getKey: async (...args: A) => {
      const tenant = requireStorageTenant(isEvent(args[0]) ? args[0] : undefined, 'A tenant cached function')
      const key = getKey ? await getKey(...args) : getDefaultKey(args)
      return `${toKeySegment(tenant.id)}:${key || '_'}`
    },
  })
}

function getDefaultKey(args: unknown[]): string {
  const rest = isEvent(args[0]) ? args.slice(1) : args
  return rest.length ? hash(rest) : ''
}
