// A stand-in for a database: hosts mapped to tenants, with a delay so that
// concurrent requests overlap. `calls` counts lookups per host for the tests.
const rows: Record<string, { id: string, public: { name: string }, private: { secret: string } } | string> = {
  'initech.localhost': { id: 'initech', public: { name: 'Initech' }, private: { secret: 'initech-server-only-secret' } },
  'hooli.test': 'hooli',
  'globex.test': 'globex',
}

export const calls: Record<string, number> = {}

export default defineTenantResolver({
  async resolve(address) {
    const { host, subdomain } = address
    if (arguments.length !== 1 || Object.keys(address).sort().join() !== 'host,rootDomain,subdomain')
      throw new Error('Unexpected resolver input')
    calls[host] = (calls[host] ?? 0) + 1
    await new Promise(resolve => setTimeout(resolve, host === 'globex.test' ? 60 : 15))
    if (host === 'broken.test')
      throw Object.assign(new Error('private database diagnostic'), { status: 302, headers: { location: 'https://other.test' } })
    if (host === 'implicit.test')
      return undefined as never
    if (host === 'static-id.test')
      return 'acme'
    if (host === 'static-row.test')
      return { id: 'Fixed', public: { name: 'private database diagnostic' } }
    if (host === 'static-host.test')
      return { id: 'dynamic', primary: { domain: 'FIXED.TEST.' } }
    if (host === 'expanded.test')
      return { id: 'dynamic', primary: { subdomain: 'BRAND' } }
    if (host === 'alias.test')
      return { id: 'Org_1', primary: { domain: 'GLOBEX.TEST.' } }
    if (host.startsWith('probe.'))
      return { id: 'probe', public: { name: JSON.stringify(address) } }
    // Tenants served on subdomains, looked up by their slug.
    if (subdomain === 'umbrella')
      return { id: 'umbrella', public: { name: 'Umbrella' }, private: { secret: 'umbrella-server-only-secret' } }
    return rows[host] ?? null
  },
  cache: {
    maxEntries: 5,
    unknownMaxAge: 0.15,
  },
})
