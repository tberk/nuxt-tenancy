export default defineEventHandler(event => ({
  tenantId: event.context.tenantInAppMiddleware,
}))
