import { defineEventHandler, getQuery } from 'nuxt/server'

// Calls the route in `?path=` as the tenant of this request.
export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, String(getQuery(event).path))
  return { status: res.status, body: res.ok ? await res.json() : null }
})
