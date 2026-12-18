// A stand-in for a database of tenants, which tests change through
// /api/db. `calls` counts resolver calls per slug or host.
interface Row { id: string, public: { name: string }, site?: { url: string } }

export const rows: Record<string, Row | null> = {
  // Tenants on subdomains, looked up by slug.
  'acme': { id: 'acme', public: { name: 'Acme' }, site: { url: 'http://acme.test' } },
  'upper': { id: 'Acme', public: { name: 'Upper' } },
  'nested': { id: 'acme:note', public: { name: 'Nested' } },
  'globex': { id: 'globex', public: { name: 'Globex' } },
  'initech': { id: 'initech', public: { name: 'Initech' } },
  // An SEO URL can name another tenant without changing the owner.
  'hooli': { id: 'hooli', public: { name: 'Hooli' }, site: { url: 'http://globex.localhost' } },
  // Custom domains.
  'acme.test': { id: 'acme', public: { name: 'Acme' }, site: { url: 'http://acme.test' } },
}

export const calls: Record<string, number> = {}

// Pause a lookup after reading the row so the test can change its owner.
export const held = new Map<string, ReturnType<typeof Promise.withResolvers<undefined>>>()
