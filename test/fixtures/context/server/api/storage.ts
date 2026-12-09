// Tenant storage: clears the tenant's keys (below `clear` unless empty) or
// writes `value` when given, then reads `key` back.
export default defineEventHandler(async (event) => {
  const { value, key = 'note', clear } = getQuery(event) as { value?: string, key?: string, clear?: string }
  const storage = useTenantStorage(event, 'data')
  if (clear !== undefined)
    await storage.clear(clear || undefined)
  if (value !== undefined)
    await storage.setItem(key, value)
  return { value: await storage.getItem(key), keys: await storage.getKeys() }
})
