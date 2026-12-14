import { defineEventHandler, getQuery, getRequestHeader } from 'nuxt/server'

// What a route called with tenantFetch receives of the visitor's credentials:
// called from outside it calls itself, with `?forward=false` as a stranger.
export default defineEventHandler(async (event) => {
  const { forward, inner } = getQuery(event)
  if (inner !== undefined) {
    return {
      tenant: getTenant(event)?.id ?? null,
      cookie: getRequestHeader(event, 'cookie') ?? null,
      authorization: getRequestHeader(event, 'authorization') ?? null,
    }
  }
  const res = await tenantFetch(event, '/api/internal/credentials?inner', forward === 'false' ? { forwardHeaders: false } : {})
  return await res.json()
})
