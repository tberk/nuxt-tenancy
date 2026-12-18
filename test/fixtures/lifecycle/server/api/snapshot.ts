import { snapshots } from '../state'

function frozen(value: unknown): boolean {
  return !value || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(frozen))
}

export default defineEventHandler((event) => {
  const hook = snapshots.get(event.context)
  const tenant = getTenant(event)
  const tenancy = getTenancy(event)
  return {
    tenancy,
    id: tenant?.id ?? null,
    frozen: frozen(tenant) && frozen(tenancy),
    stable: event.context.emptyAtEntry && hook?.tenancy === tenancy && hook.tenant === tenant
      && !Reflect.set(event.context, 'tenancy', null) && !Reflect.set(event.context, 'tenant', null)
      && getTenancy(event) === tenancy && getTenant(event) === tenant,
  }
})
