import { calls, held, rows } from './db'

export default defineTenantResolver({
  cache: { maxPending: 3 },
  async resolve({ host, subdomain }) {
    const key = subdomain ?? host
    calls[key] = (calls[key] ?? 0) + 1
    const row = rows[key] ?? null
    const gate = held.get(key)
    if (gate)
      await gate.promise
    return row
  },
})
