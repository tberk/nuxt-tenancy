// On an ignored path: resolved on demand.
export default defineEventHandler(async (event) => {
  const before = getTenancy(event)
  const tenancy = await resolveTenancy(event)
  return { before, tenancy, tenant: getTenant(event)?.id ?? null, hooked: event.context.hooked ?? null }
})
