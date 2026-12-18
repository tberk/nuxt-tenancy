import { defineEventHandler } from 'nuxt/server'

// Shows which request headers a cached fill passes to a local call.
export default defineEventHandler(event => Object.fromEntries(event.req.headers))
