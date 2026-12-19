import { owners, trace } from './state'

owners.set('outside.test', 'globex')

function resolve({ host }: { host: string }) {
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
      ? { name: 'Acme', url: 'https://globex.localhost/app/?query=ignored#hash', indexable: false, color: 'crimson' }
      : { name: 'Globex', indexable: true, env: 'production', _priority: 99, _context: 'spoofed', unexpected: 'spoofed' },
  }
}

export default defineTenantResolver({ cache: false, resolve })
