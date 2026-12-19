// Stand-in for a database of active, verified addresses. Both Hooli hosts
// point to one record, so changing the primary updates both answers.
const hooli = {
  id: 'hooli',
  primary: { domain: 'hooli.localhost' },
  public: { name: 'Hooli', color: '#16a34a' },
  private: { plan: 'pro' },
} as const

const umbrella = {
  id: 'umbrella',
  public: { name: 'Umbrella', color: '#9333ea' },
  private: { plan: 'free' },
} as const

const database = new Map<string, typeof hooli | typeof umbrella>([
  ['hooli.localhost', hooli],
  ['store.localhost', hooli],
  ['umbrella.test', umbrella],
])

export default defineTenantResolver({
  // Optional. Omit cache when each request needs a fresh lookup.
  cache: { maxAge: 30, unknownMaxAge: 3, maxEntries: 1000 },
  async resolve({ host }) {
    // Simulate a database round trip. A local cache hit skips this delay.
    await new Promise(resolve => setTimeout(resolve, 200))
    const tenant = database.get(host)
    return tenant ? { ...tenant, site: { name: tenant.public.name, indexable: false } } : null
  },
})
