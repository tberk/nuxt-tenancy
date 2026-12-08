import { defineEventHandler, serverFetch } from 'nuxt/server'

// serverFetch alone, for comparison: it forwards cookies, not the host.
export default defineEventHandler(async (event) => {
  const res = await serverFetch(event, '/api/internal/whoami')
  return { status: res.status, body: res.ok ? await res.json() : null }
})
