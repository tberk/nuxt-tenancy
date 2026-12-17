import { counts, gate, owners, trace } from './state'

export default defineTenantResolver({
  cache: false,
  async resolve({ host }) {
    counts.lookups++
    trace.push('lookup')
    const id = owners.get(host)
    if (gate.holdNext) {
      gate.holdNext = false
      await new Promise<void>((resolve) => {
        gate.release = resolve
      })
    }
    return id ? { id, public: { name: id }, private: { plan: id } } : null
  },
})
