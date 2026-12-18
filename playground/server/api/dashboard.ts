// Reuse the request's snapshot and check the API's own scope. The handler
// is the auto-imported one, whose event on Nitro v2 is an h3 event.
export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, '/api/plan', { forwardHeaders: false })
  return { exportsEnabled: res.ok && (await res.json()).exportsEnabled === true }
})
