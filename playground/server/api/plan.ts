// The tenant's plan is server-only data. 404 on the apex.
export default defineEventHandler(event => ({ plan: requireTenant(event).private.plan }))
