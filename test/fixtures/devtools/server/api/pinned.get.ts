export default defineEventHandler(async (event) => {
  const response = await tenantFetch(event, '/api/owner', { forwardHeaders: false })
  return response.json()
})
