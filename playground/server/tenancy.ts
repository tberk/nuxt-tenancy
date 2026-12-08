// Tenants that are not in nuxt.config.ts are looked up here, as an app would
// look them up in a database. Open http://hooli.localhost:3000 to see one.
const database = new Map([
  ['hooli.localhost', { id: 'hooli', public: { name: 'Hooli', color: '#16a34a' }, plan: 'pro' as const }],
])

export default defineTenantResolver(async (host) => {
  // Stands in for the round trip to a database. Answers are cached per host,
  // so only the first request to a host waits.
  await new Promise(resolve => setTimeout(resolve, 200))
  return database.get(host) ?? null
})
