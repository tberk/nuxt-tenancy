import { defineEventHandler, getRequestHost } from 'nuxt/server'

export default defineEventHandler(event => ({
  host: getRequestHost(event),
}))
