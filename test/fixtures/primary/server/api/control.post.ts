import { clearTenantLookupCache } from '../../../../../src/runtime/server/resolver'
import { trace } from '../state'
import { holds, policy, rows, waiting } from '../tenancy'

export default defineEventHandler(async (event) => {
  const { action } = getQuery(event)
  if (action === 'instance')
    return useRuntimeConfig(event).prototypeInstance
  if (action === 'trace')
    return trace.splice(0)
  if (action === 'waiting')
    return [...waiting.keys()].sort()
  if (action === 'stats')
    return getTenantLookupCacheStats()

  const change = await readBody(event)
  if (change.clear)
    await clearTenantLookupCache()
  for (const host in change.rows)
    rows.set(host, change.rows[host])
  Object.assign(policy, change.policy)
  for (const name of change.hold ?? [])
    holds.add(name)
  for (const name of change.release ?? []) {
    waiting.get(name)?.()
    waiting.delete(name)
  }
  return true
})
