import { snapshots } from '../state'

function frozen(value: unknown): boolean {
  return !value || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(frozen))
}

export default defineEventHandler(async (event) => {
  const hook = snapshots.get(event.context)
  const tenant = getTenant(event)
  const tenancy = getTenancy(event)
  const repeated = await Promise.all([resolveTenancy(event), resolveTenancy(event)])
  return {
    tenancy,
    id: tenant?.id ?? null,
    frozen: frozen(tenant) && frozen(tenancy),
    stable: hook?.tenancy === tenancy && hook.tenant === tenant && repeated.every(value => value === tenancy)
      && !Reflect.set(event.context, 'tenancy', null) && !Reflect.set(event.context, 'tenant', null)
      && getTenancy(event) === tenancy && getTenant(event) === tenant,
  }
})
