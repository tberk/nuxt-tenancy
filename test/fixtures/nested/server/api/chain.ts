import { defineEventHandler, serverFetch } from 'nuxt/server'
import { gate } from '../state'
import { inspect } from '../inspect'
import { tenantFetch } from '../pin'

export default defineEventHandler(async (event) => {
  const before = inspect(event)
  await new Promise<void>((resolve) => {
    gate.release = resolve
  })
  const pinned = await tenantFetch(event, '/api/tenant')
  const ordinary = await serverFetch(event, '/api/tenant', { headers: { host: before.authority! } })
  return { before, pinned: await pinned.json(), ordinary: await ordinary.json(), after: inspect(event) }
})
