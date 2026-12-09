// A route that calls another route of the app as the same tenant. The handler
// is the auto-imported one, whose event on Nitro v2 is an h3 event.
export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, '/api/plan')
  return { plan: res.ok ? (await res.json()).plan : null }
})
