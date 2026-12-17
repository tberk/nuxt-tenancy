import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, '/api/tenant')
  return { outer: getTenant(event)?.id ?? null, inner: await res.json() }
})
