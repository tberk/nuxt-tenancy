import { AsyncLocalStorage } from 'node:async_hooks'
import { TenancyConfigError } from '../shared/options'
import { deepFreeze, getTenantById } from '../shared/resolve'
import type { Tenant, TenantDefinition } from '../shared/types'
import { getOptions } from './options'

// The tenant that code outside a request runs as. Each call of
// runWithTenant() has its own store, which async work it starts inherits, so
// concurrent calls never see each other's tenant.
const storage = new AsyncLocalStorage<Readonly<Tenant>>()

/** An independent request must not inherit a task's tenant. */
export function withoutTenant<T>(fn: () => T): T {
  return storage.exit(fn)
}

/** The tenant of the innermost runWithTenant() call, or `null` outside one. */
export function getContextTenant(): Readonly<Tenant> | null {
  return storage.getStore() ?? null
}

/**
 * Run `fn` as a tenant, for code that has no request: Nitro tasks, queue
 * workers, scheduled jobs and scripts. Inside it, and in all async work it
 * starts, `getTenant()`, `requireTenant()`, `useTenantStorage()` and tenant
 * cached functions called without an event use this tenant. Calls can nest;
 * the innermost tenant wins. Returns what `fn` returns.
 *
 * Takes a tenant id, which must be in `tenants` when that option is set, or a
 * tenant with its data, such as a row the app loaded itself. With the lookup
 * resolver, pass the tenant: an id alone has no data.
 *
 * Inside a request, `getTenant(event)` still returns the request's tenant.
 *
 * @example
 * ```ts
 * // server/tasks/digest.ts
 * export default defineTask({
 *   meta: { name: 'digest' },
 *   async run() {
 *     for (const tenant of await db.tenants.list())
 *       await runWithTenant(tenant, () => sendDigest())
 *     return { result: 'ok' }
 *   },
 * })
 * ```
 */
export function runWithTenant<T>(tenant: TenantDefinition, fn: () => T): T {
  return storage.run(toContextTenant(tenant), fn)
}

function toContextTenant(input: TenantDefinition): Readonly<Tenant> {
  const options = getOptions()
  if (typeof input === 'string') {
    const id = input.trim()
    if (!id)
      throw new TypeError('[nuxt-tenancy] runWithTenant() got an empty tenant id.')
    if (options.tenants && !options.tenants.some(tenant => tenant.id === id))
      throw new TenancyConfigError(`runWithTenant() got the tenant id "${id}", which is not in "tenants".`)
    return getTenantById(id, options)
  }
  if (typeof input !== 'object' || input === null || Array.isArray(input) || typeof input.id !== 'string' || !input.id.trim())
    throw new TypeError('[nuxt-tenancy] runWithTenant() takes a tenant id or an object with an `id`.')
  if (input.public !== undefined && (typeof input.public !== 'object' || input.public === null || Array.isArray(input.public)))
    throw new TypeError(`[nuxt-tenancy] runWithTenant() got tenant "${input.id}" with a "public" field that is not an object.`)
  // A frozen copy, so the caller's object can change without changing the
  // tenant that the work runs as.
  return deepFreeze(structuredClone({ ...input, public: { ...input.public } }) as Tenant)
}
