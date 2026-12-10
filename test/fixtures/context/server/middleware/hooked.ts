import { defineEventHandler } from 'nuxt/server'

// Says on every response whether the `tenancy:resolved` hook ran for it.
export default defineEventHandler((event) => {
  event.res.headers.set('x-hooked', event.context.hooked ?? 'none')
})
