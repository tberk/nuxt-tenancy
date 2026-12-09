import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(event => ({ ok: true, tenant: getTenant(event)?.id ?? null }))
