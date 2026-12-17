import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const page = await tenantFetch(event, '/cached', {
    forwardHeaders: false,
    // The request's scheme wins over a header supplied by the caller.
    headers: { 'x-forwarded-proto': 'http' },
  })
  return page.text()
})
