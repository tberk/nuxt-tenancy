import { rows } from '../db'

// The module's own Nitro storage, the same on Nitro v2 and v3.
import nitro from '#nuxt-tenancy/nitro'

// Writes `value` to `key` through tenant storage, then reads it back from
// Nitro's storage under the key that tenantStorageKey() names. `?as=` runs
// as that tenant with runWithTenant(), without the event.
export default defineEventHandler(async (event) => {
  const { value, key = 'note', as } = getQuery(event) as { value?: string, key?: string, as?: string }
  const run = async (storage: ReturnType<typeof useTenantStorage>, name: string) => {
    if (value !== undefined)
      await storage.setItem(key, value)
    return { key: name, raw: await nitro.useStorage().getItem(name) }
  }
  if (as)
    return runWithTenant(rows[as]!, () => run(useTenantStorage('data'), tenantStorageKey('data', key)))
  return run(useTenantStorage(event, 'data'), tenantStorageKey(event, 'data', key))
})
