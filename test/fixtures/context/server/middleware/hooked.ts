import { defineEventHandler } from 'nuxt/server'

// Shows whether the `tenancy:resolved` hook ran for it.
export default defineEventHandler((event) => {
  // Opaque IDs can contain characters that HTTP headers cannot carry.
  const hooked = event.context.hooked ?? 'none'
  event.res.headers.set('x-hooked', /^[\x20-\x7E]+$/.test(hooked) ? hooked : 'resolved')
})
