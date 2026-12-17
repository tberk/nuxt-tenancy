import { held } from '../db'

export default defineEventHandler(async (event) => {
  const { action, key } = getQuery(event)
  if (action === 'hold')
    held.set(String(key), Promise.withResolvers<undefined>())
  if (action === 'release') {
    for (const gate of held.values())
      gate.resolve(undefined)
    held.clear()
  }
  if (action === 'clear')
    await clearTenantLookupCache()
  return getTenantLookupCacheStats()
})
