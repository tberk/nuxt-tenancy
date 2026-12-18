export default defineEventHandler((event) => {
  const tenant = getTenant(event)
  return [
    getTenantUrl('acme', { event }),
    getTenantUrl({ id: 'globex', site: { url: 'http://acme.test' } }, { event }),
    tenant && getTenantUrl(tenant, { event }),
  ]
})
