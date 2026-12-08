import { defineEventHandler, getQuery } from 'nuxt/server'

// `?host=` asks tenantFetch to send another host, which it must ignore.
export default defineEventHandler(async (event) => {
  const { host } = getQuery(event)
  const res = await tenantFetch(event, '/api/internal/whoami', {
    headers: typeof host === 'string' ? { host } : {},
  })
  return { status: res.status, body: res.ok ? await res.json() : null }
})
