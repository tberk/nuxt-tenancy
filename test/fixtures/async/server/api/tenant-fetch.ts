// The tenant that /api/tenant sees when called with tenantFetch.
export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, '/api/tenant')
  return res.json()
})
