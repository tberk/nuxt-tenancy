import { defineEventHandler } from 'nuxt/server'
import { counts } from '../state'

export default defineEventHandler((event) => {
  if (new URL(event.req.url).pathname !== '/app/api/control')
    counts.middleware++
})
