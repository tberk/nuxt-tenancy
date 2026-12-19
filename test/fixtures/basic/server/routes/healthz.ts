import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(event => ({
  ok: true,
  tenancy: getTenancy(event),
  link: getTenantUrl('globex', { event }),
}))
