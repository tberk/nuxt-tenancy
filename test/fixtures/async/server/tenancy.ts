// A stand-in for a database: hosts mapped to tenants, with a delay so that
// concurrent requests overlap. `calls` counts lookups per host for the tests.
const rows: Record<string, { id: string, public: { name: string }, private: { secret: string } } | string> = {
  'initech.localhost': { id: 'initech', public: { name: 'Initech' }, private: { secret: 'initech-server-only-secret' } },
  'hooli.test': 'hooli',
  'globex.test': 'globex',
}

export const calls: Record<string, number> = {}

export default defineTenantResolver({
  async resolve(host, _event, { subdomain }) {
    calls[host] = (calls[host] ?? 0) + 1
    await new Promise(resolve => setTimeout(resolve, 100))
    if (host === 'broken.test')
      throw new Error('database down')
    // Tenants served on subdomains, looked up by their slug.
    if (subdomain === 'umbrella')
      return { id: 'umbrella', public: { name: 'Umbrella' }, private: { secret: 'umbrella-server-only-secret' } }
    return rows[host] ?? null
  },
  cache: {
    maxEntries: 5,
    unknownMaxAge: 0.5,
  },
})
