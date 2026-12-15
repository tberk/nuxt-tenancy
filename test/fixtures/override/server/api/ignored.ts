// On a path in `ignorePaths`: resolved on demand.
export default defineEventHandler(async event => ({ tenancy: await resolveTenancy(event) }))
