type Event = Parameters<typeof getTenant>[0]

export const counts: Record<string, number> = {}

// Cached per tenant: the key from `getKey` is the same for every tenant.
export const getReport = defineTenantCachedFunction(async (event: Event, name: string) => {
  const tenant = (event ? getTenant(event) : getTenant())!.id
  counts[tenant] = (counts[tenant] ?? 0) + 1
  await new Promise(resolve => setTimeout(resolve, 10))
  return { tenant, name, run: counts[tenant] }
}, { name: 'report', maxAge: 60, getKey: (_event, name) => name })
