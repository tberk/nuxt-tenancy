import { defineEventHandler, getRequestURL } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const response = await tenantFetch(event, '/api/render')
  const link = getTenantUrl(requireTenant(event), { event, path: '/app/owner' })
  return { link, origin: getRequestURL(event).origin, cached: await response.json() }
})
