export default defineEventHandler(async (event) => {
  const { owner } = getQuery(event)
  if (owner !== 'first' && owner !== 'second')
    throw createError({ statusCode: 400 })
  shop.owner = owner
  await invalidateTenantLookup({ host: shop.host })
  return { owner }
})
