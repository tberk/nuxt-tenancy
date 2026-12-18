import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler((event) => {
  event.res.headers.set('x-site', getSiteConfig(event).name)
})
