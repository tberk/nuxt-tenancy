import { counts, owners } from './state'

export default defineTenantResolver({
  cache: false,
  resolve(host) {
    counts.lookups++
    return owners.get(host) ?? null
  },
})
