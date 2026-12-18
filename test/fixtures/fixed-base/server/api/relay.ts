import { defineEventHandler, getRequestURL } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const response = await tenantFetch(event, '/api/render')
  return { origin: getRequestURL(event).origin, cached: await response.json() }
})
