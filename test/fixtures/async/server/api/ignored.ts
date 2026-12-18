export default defineEventHandler(event => ({ tenancy: getTenancy(event) }))
