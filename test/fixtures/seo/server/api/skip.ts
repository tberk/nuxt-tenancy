export default defineEventHandler((event) => {
  const { name, color } = getSiteConfig(event)
  return { name, color, tenant: getTenant(event)?.id ?? null }
})
