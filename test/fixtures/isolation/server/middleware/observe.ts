import { defineEventHandler, getRouteRules } from 'nuxt/server'
import { gate, trace } from '../state'

export default defineEventHandler((event) => {
  const { tenancy } = event.context
  if (!tenancy || !getRouteRules(event).cache)
    return
  const owner = tenancy.tenantId ?? tenancy.state
  // Return immutable headers before staging a cookie or reaching a handler.
  const { pathname } = new URL(event.req.url)
  if (pathname === '/app/zone/redirect')
    return Response.redirect(`https://${owner}.localhost/app/`, 308)
  if (pathname === '/app/zone/upstream')
    return fetch(`data:text/plain,${owner}`)
  event.res.headers.append('set-cookie', `visit=${owner}; Path=/app/`)

  event.context.fill = async (headers: Headers) => {
    trace.push('fill')
    if (gate.holdNext) {
      gate.holdNext = false
      await new Promise<void>((resolve) => {
        gate.release = resolve
      })
    }
    const url = new URL(event.req.url)
    const authority = headers.get('x-forwarded-host')?.split(',').at(-1)?.trim() ?? headers.get('host')
    return [owner, headers.get('x-forwarded-proto') ?? 'http', authority, tenancy.host,
      headers.get('accept-language'), event.req.method, url.searchParams.get('q'), crypto.randomUUID()].join('|')
  }
})
