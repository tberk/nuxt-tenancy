import { counts, owners, trace } from './state'

export default defineTenantResolver({
  cache: false,
  resolve({ host }) {
    counts.lookups++
    trace.push('lookup')
    const id = owners.get(host)
    return id ? { id, public: { name: id.toUpperCase() }, private: { plan: 'private-plan' }, site: { name: id + '-site', ...id === 'acme' && { color: 'acme-color' } } } : null
  },
})
