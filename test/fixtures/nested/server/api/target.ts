import { defineEventHandler } from 'nuxt/server'
import { inspect } from '../inspect'
import { trace } from '../state'

export default defineEventHandler((event) => {
  trace.push('target')
  const result = inspect(event)
  event.context.visitor = 'child'
  event.res.headers.set('x-child', 'yes')
  if (new URL(event.req.url).searchParams.has('ssr')) {
    const { cookie, authorization, ...publicResult } = result
    return { ...publicResult, hostHeader: event.req.headers.get('host'), cookieOK: cookie === 'session=ssr', authOK: authorization === 'Bearer ssr' }
  }
  return result
})
