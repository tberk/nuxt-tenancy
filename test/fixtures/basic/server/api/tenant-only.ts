export default defineEventHandler(event => ({
  id: requireTenant(event).id,
}))
