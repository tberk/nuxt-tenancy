export default defineEventHandler(event => ({
  tenancy: getTenancy(event),
  tenant: getTenant(event),
  hooked: event.context.hooked ?? null,
}))
