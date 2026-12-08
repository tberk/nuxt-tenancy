// getTenant and getTenancy are auto-imported by the module.
export default defineEventHandler(event => ({
  tenant: getTenant(event),
  tenancy: getTenancy(event),
}))
