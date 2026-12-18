import { rows } from '../db'

// A request that reads another tenant on purpose: inside runWithTenant(),
// a call without the event is the other tenant's, and one with the event is
// still the request's own.
export default defineEventHandler((event) => {
  const { as } = getQuery(event) as { as: string }
  return runWithTenant(rows[as]!, async () => ({
    context: await getReport(undefined, 'monthly'),
    event: await getReport(event, 'monthly'),
    tenant: { context: getTenant()?.id ?? null, event: getTenant(event)?.id ?? null },
    storage: {
      context: await useTenantStorage('data').getItem('note'),
      event: await useTenantStorage(event, 'data').getItem('note'),
    },
  }))
})
