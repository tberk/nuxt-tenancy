import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const response = await tenantFetch(event, '/api/cached?scheme', {
    forwardHeaders: false,
    // The request's scheme wins over a header supplied by the caller.
    headers: { 'x-forwarded-proto': 'http' },
  })
  return response.json()
})
