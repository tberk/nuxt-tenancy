// On a path in `ignorePaths`: resolved on demand.
export default defineEventHandler(async (event) => {
  const [tenancy, again] = await Promise.all([resolveTenancy(event), resolveTenancy(event)])
  return { tenancy, same: tenancy === again, frozen: Object.isFrozen(tenancy.overridden) }
})
