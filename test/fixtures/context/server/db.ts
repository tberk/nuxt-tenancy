// A stand-in for a database of tenants, which tests change through
// /api/db. `calls` counts resolver calls per host or path.
interface Row { id: string, public: { name: string }, site?: { url: string } }

export const rows: Record<string, Row | null> = {
  // Tenants on subdomains, looked up by slug.
  'acme': { id: 'acme', public: { name: 'Acme' }, site: { url: 'http://acme.test' } },
  'globex': { id: 'globex', public: { name: 'Globex' } },
  'initech': { id: 'initech', public: { name: 'Initech' } },
  // Its primary host is another tenant's, so it is never redirected there.
  'hooli': { id: 'hooli', public: { name: 'Hooli' }, site: { url: 'http://globex.localhost' } },
  // Custom domains.
  'acme.test': { id: 'acme', public: { name: 'Acme' }, site: { url: 'http://acme.test' } },
}

export const calls: Record<string, number> = {}
