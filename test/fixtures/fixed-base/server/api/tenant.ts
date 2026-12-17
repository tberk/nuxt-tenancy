import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler((event) => {
  return {
    tenant: getTenant(event)?.id ?? null,
    hooked: event.context.hooked ?? null,
  }
})
