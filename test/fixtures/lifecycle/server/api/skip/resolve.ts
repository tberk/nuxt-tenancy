export default defineEventHandler(async (event) => {
  const empty = getTenancy(event) === null && getTenant(event) === null
  const [first, second] = await Promise.all([resolveTenancy(event), resolveTenancy(event)])
  return { empty, same: first === second && first === getTenancy(event), id: getTenant(event)?.id }
})
