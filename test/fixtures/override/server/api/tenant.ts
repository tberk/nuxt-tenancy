export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  tenancy: getTenancy(event),
}))
