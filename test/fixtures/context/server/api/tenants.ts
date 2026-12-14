// Without a `tenants` list: the lookup resolver's tenants are not listed.
export default defineEventHandler(() => ({ tenants: getTenants() }))
