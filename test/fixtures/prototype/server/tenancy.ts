import { counts, owners, trace } from './state'

export default defineTenantResolver({
  cache: false,
  resolve({ host }) {
    counts.lookups++
    trace.push('lookup')
    return owners.get(host) ?? null
  },
})
