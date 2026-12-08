// An app's own server middleware, which must run after the module's and see the tenant.
export default defineEventHandler((event) => {
  event.context.tenantInAppMiddleware = getTenant(event)?.id ?? null
})
