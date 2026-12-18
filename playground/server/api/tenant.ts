// Keep server fields private and send only the link this page needs.
export default defineEventHandler((event) => {
  const tenant = getTenant(event)
  return {
    tenant: tenant ? { id: tenant.id, public: tenant.public } : null,
    tenancy: getTenancy(event),
    help: tenant && getTenantUrl(tenant, { event, path: '/settings/help' }),
  }
})
