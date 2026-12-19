// Tenants that are not in nuxt.config.ts are looked up here, as an app would
// look them up in a database. Open http://hooli.localhost:3000 to see one.
// Umbrella is on a custom domain that does not resolve on this machine: in
// `nuxt dev`, open it through the development override, from the home page.
const database = new Map([
  ['hooli.localhost', { id: 'hooli', public: { name: 'Hooli', color: '#16a34a' }, private: { plan: 'pro' as const } }],
  ['umbrella.test', { id: 'umbrella', public: { name: 'Umbrella', color: '#9333ea' }, private: { plan: 'free' as const } }],
])

export default defineTenantResolver({
  cache: { maxAge: 30, unknownMaxAge: 3, maxEntries: 1000 },
  async resolve({ host }) {
    // Simulate a database round trip. A local cache hit skips this delay.
    await new Promise(resolve => setTimeout(resolve, 200))
    const tenant = database.get(host)
    return tenant ? { ...tenant, site: { name: tenant.public.name, indexable: false } } : null
  },
})
