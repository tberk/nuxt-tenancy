import { defineEventHandler, getRequestHeader } from 'nuxt/server'

export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  scheme: getRequestHeader(event, 'x-forwarded-proto'),
  render: Math.random().toString(36).slice(2),
}))
