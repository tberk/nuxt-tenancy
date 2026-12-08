/**
 * The two playground tenants. Open them at http://acme.localhost:3000 and
 * http://globex.localhost:3000: browsers resolve `*.localhost` to the loopback
 * address, so no hosts-file edits are needed.
 *
 * Until the module resolves tenants, the playground only shows the host each
 * request arrived on.
 */
export const tenants = [
  { id: 'acme', name: 'Acme Corp', host: 'acme.localhost' },
  { id: 'globex', name: 'Globex', host: 'globex.localhost' },
] as const
