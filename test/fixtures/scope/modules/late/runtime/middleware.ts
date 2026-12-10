import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler((event) => {
  event.res.headers.set('x-late', event.context.tenancy?.state ?? 'none')
})
