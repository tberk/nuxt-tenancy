import { defineEventHandler } from 'nuxt/server'

// Only requests that reach application middleware get this header.
export default defineEventHandler((event) => {
  event.res.headers.set('x-stamp', getTenant(event)?.id ?? getTenancy(event)?.state ?? 'none')
})
