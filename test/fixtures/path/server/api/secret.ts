import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(event => ({ secret: requireTenant(event).secret ?? null }))
