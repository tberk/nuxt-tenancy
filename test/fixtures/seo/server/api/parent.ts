import { defineEventHandler, serverFetch } from 'nuxt/server'
import { tenantFetch } from '../pin'
import { gate } from '../state'

export default defineEventHandler(async (event) => {
  const before = getSiteConfig(event).name
  if (gate.holdNext) {
    gate.holdNext = false
    await new Promise<void>((resolve) => {
      gate.release = resolve
    })
  }
  const pinned = await tenantFetch(event, '/api/target')
  const ordinary = await serverFetch(event, '/api/target', { headers: { host: event.req.headers.get('host')! } })
  return {
    initial: event.context.initial,
    before,
    pinned: await pinned.json(),
    ordinary: await ordinary.json(),
    after: getSiteConfig(event).name,
  }
})
