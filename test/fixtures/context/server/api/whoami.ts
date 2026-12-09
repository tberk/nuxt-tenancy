export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  tenancy: getTenancy(event),
  hooked: event.context.hooked ?? null,
  // Outside runWithTenant(), with no event: no tenant.
  contextTenant: getTenant()?.id ?? null,
}))
