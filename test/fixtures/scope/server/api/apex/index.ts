import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(event => ({
  route: 'apex',
  tenant: getTenant(event)?.id ?? null,
  state: getTenancy(event)?.state ?? null,
}))
