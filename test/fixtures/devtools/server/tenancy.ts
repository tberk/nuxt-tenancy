// A tenant that only the lookup resolver knows, as hooli.localhost is in the
// playground. Each call is counted: opening the DevTools tab must cause none.
export default defineTenantResolver((host) => {
  lookups.set(host, (lookups.get(host) ?? 0) + 1)
  return host === 'hooli.localhost' ? { id: 'hooli', public: { name: 'Hooli', color: '#16a34a' }, plan: 'secret-plan' } : null
})
