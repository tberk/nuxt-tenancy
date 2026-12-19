/**
 * The two configured tenants. See server/tenancy.ts for lookup. Open them at http://acme.localhost:3000 and
 * http://globex.localhost:3000: browsers resolve `*.localhost` to the loopback
 * address, so no hosts-file edits are needed.
 */
export const tenants = [
  { id: 'acme', name: 'Acme Corp', color: '#e11d48', host: 'acme.localhost' },
  { id: 'globex', name: 'Globex', color: '#2563eb', host: 'globex.localhost' },
] as const
