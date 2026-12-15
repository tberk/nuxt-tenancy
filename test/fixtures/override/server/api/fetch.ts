// The same tenant, through an in-process request.
export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, '/api/tenant')
  return res.json()
})
