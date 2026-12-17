import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(event => ({ tenant: getTenant(event)?.id ?? null }))
