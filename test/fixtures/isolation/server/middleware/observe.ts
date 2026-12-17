import { defineEventHandler } from 'nuxt/server'
import { gate, trace } from '../state'

export default defineEventHandler((event) => {
  if (!event.context.publicVary)
    return
  const { tenancy } = event.context
  const owner = tenancy.tenantId ?? (tenancy.reserved ? 'reserved' : tenancy.state)
  event.res.headers.append('set-cookie', `visit=${owner}; Path=/app/`)

  function check(headers: Headers) {
    if (headers.has('x-nuxt-tenancy-cache') || headers.has('x-nuxt-tenancy-override'))
      throw new Error('Selector visible to application')
  }
  check(event.req.headers)
  event.context.fill = async (headers: Headers) => {
    check(headers)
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
