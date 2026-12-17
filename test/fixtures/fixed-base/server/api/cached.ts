import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  render: Math.random().toString(36).slice(2),
}))
