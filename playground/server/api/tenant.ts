// Match the public projection used for hydration.
export default defineEventHandler((event) => {
  const tenant = getTenant(event)
  return {
    tenant: tenant ? { id: tenant.id, public: tenant.public } : null,
    tenancy: getTenancy(event),
  }
})
