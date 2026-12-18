import { defineEventHandler } from 'nuxt/server'
import { trace } from '../../state'

export default defineEventHandler((event) => {
  trace.push('shared')
  return { tenancy: event.context.tenancy ?? null, id: crypto.randomUUID() }
})
