// A tenant that only the lookup resolver knows, as hooli.localhost is in the
// playground. Each call is counted: opening the DevTools tab must cause none.
export default defineTenantResolver({
  cache: {},
  resolve({ host }) {
    lookups.set(host, (lookups.get(host) ?? 0) + 1)
    if (host === shop.host)
      return shop.owner
    if (host === 'alias.localhost')
      return { id: 'alias', site: { url: 'https://primary.localhost' } }
    if (host === 'primary.localhost')
      throw new Error('Primary host lookup failed')
    return host === 'hooli.localhost' ? { id: 'hooli', public: { name: 'Hooli', color: '#16a34a' }, private: { plan: 'secret-plan' } } : null
  },
})
