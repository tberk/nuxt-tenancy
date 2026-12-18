import { inspect } from 'node:util'
import { createError, useServerHooks } from 'nuxt/server'
import nitro from '#nuxt-tenancy/nitro'
import { counts, gate, trace } from '../state'

async function checkpoint() {
  const action = gate.hook
  gate.hook = undefined
  if (action === 'hold') {
    await new Promise<void>((resolve) => {
      gate.release = resolve
    })
    trace.push('released')
  }
  if (action === 'fail') {
    trace.push('failed')
    throw createError({ status: 503, statusText: 'Hook Failed' })
  }
}

export default () => {
  const hooks = useServerHooks()
  hooks.hook('request', (event) => {
    if (nitro.isRenderingError(event))
      trace.push('error-request')
  })
  hooks.hook('tenancy:resolved', () => {
    counts.resolved++
    trace.push('resolved')
    return checkpoint()
  })
  hooks.hook('tenancy:unknown', ({ tenancy }) => {
    counts.unknown++
    trace.push('unknown')
    if (tenancy.host === 'observer.localhost') {
      trace.push('failed')
      throw Object.assign(new Error('Observer failed'), {
        token: 'private-token',
        [inspect.custom]() {
          trace.push('inspect')
          throw new Error('Cannot format this error')
        },
      })
    }
    return checkpoint()
  })
  hooks.hook('dev:ssr-logs', ({ path, logs }) => {
    if (path.endsWith('/api/apex?observer=1'))
      trace.push(`ssr-logs:${logs.length}`)
  })
  hooks.hook('render:html', () => {
    counts.renders++
    trace.push('render')
  })
}
