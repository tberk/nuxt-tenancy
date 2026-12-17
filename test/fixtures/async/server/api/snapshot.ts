export default defineEventHandler((event) => {
  const tenant = requireTenant(event)
  return {
    id: tenant.id,
    name: tenant.public.name,
    frozen: [tenant, tenant.public, tenant.private, tenant.primary].every(Object.isFrozen),
    mutable: Reflect.set(tenant.private, 'secret', 'changed'),
  }
})
