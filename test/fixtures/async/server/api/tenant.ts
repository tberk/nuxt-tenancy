export default defineEventHandler(event => ({
  tenant: getTenant(event),
  tenancy: getTenancy(event),
}))
