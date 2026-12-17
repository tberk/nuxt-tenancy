// Select the one field this demo shares. Never return the whole private record.
export default defineEventHandler((event) => {
  const tenant = getTenant(event)
  return {
    tenant: tenant ? { id: tenant.id, public: tenant.public } : null,
    plan: tenant?.private.plan,
    tenancy: getTenancy(event),
  }
})
