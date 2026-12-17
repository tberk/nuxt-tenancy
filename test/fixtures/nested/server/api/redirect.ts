import { defineEventHandler } from 'nuxt/server'
import { trace } from '../state'

export default defineEventHandler(() => {
  trace.push('redirect')
  return new Response(null, { status: 307, headers: { location: '/app/api/target' } })
})
