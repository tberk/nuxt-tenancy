// Call another route with the request's host and tenant headers. The handler
// is the auto-imported one, whose event on Nitro v2 is an h3 event.
export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, '/api/plan')
  return { plan: res.ok ? (await res.json()).plan : null }
})
