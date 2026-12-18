export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  tenancy: getTenancy(event),
  bound: 'tenant' in event.context || 'tenancy' in event.context,
}))
