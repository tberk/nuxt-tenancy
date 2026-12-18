// Only the feature flag is public. Keep the billing plan on the server.
export default defineEventHandler(event => ({ exportsEnabled: requireTenant(event).private.plan === 'pro' }))
