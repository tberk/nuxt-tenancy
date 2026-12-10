import { defineEventHandler } from 'nuxt/server'

// What an app's own server middleware adds to a response: it runs after the
// tenant is resolved, for every request, also one that ends in a 404.
export default defineEventHandler((event) => {
  event.res.headers.set('x-stamp', getTenant(event)?.id ?? getTenancy(event)?.state ?? 'none')
})
