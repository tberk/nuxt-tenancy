import { defineEventHandler } from 'nuxt/server'
import { counts, gate, trace } from '../../state'

export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store')
  const tenant = requireTenant(event)
  const host = getTenancy(event)!.host
  const id = event.context.params!.id
  if (id !== tenant.id)
    return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
  const run = ++counts.handlers
  trace.push(`feed:${id}:${tenant.id}:${host}`)
  if (gate.holdNext) {
    gate.holdNext = false
    await new Promise<void>((resolve) => {
      gate.release = resolve
    })
  }
  const paths = id === 'acme' ? ['anvils'] : ['engines', 'rockets']
  return paths.map(path => ({ loc: '/' + path, owner: tenant.id, host, run }))
})
