import { owners, trace } from './state'

export type Address = { domain: string } | { subdomain: string }
owners.set('outside.test', 'globex')

export function resolve({ host }: { host: string }) {
  trace.push('lookup:' + host)
  const id = owners.get(host)
  if (!id)
    return null
  return {
    id,
    private: { secret: 'private-plan' },
    primary: { subdomain: id },
    // Deliberately point Acme's canonical at a DIFFERENT owner. Neither
    // resolution nor a verified redirect may follow this metadata.
    site: id === 'acme'
      ? { name: 'Acme', url: 'https://globex.localhost', indexable: false, color: 'crimson' }
      : { name: 'Globex', indexable: true, env: 'production', _priority: 99, _context: 'spoofed' },
  }
}

export default defineTenantResolver({ cache: false, resolve: host => resolve({ host }) })
