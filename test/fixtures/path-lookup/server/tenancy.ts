// Tenants as a database would hold them: by slug, with an id of their own.
const tenants: Record<string, { id: string, name: string }> = {
  acme: { id: 'tenant-1', name: 'Acme Corp' },
  globex: { id: 'tenant-2', name: 'Globex' },
}

export const calls: string[] = []

export default defineTenantResolver((host, _event, { path }) => {
  calls.push(path ? `${host}/${path}` : host)
  // A tenant on its own domain is found by the host.
  if (host === 'acme.io')
    return 'tenant-1'
  const row = path ? tenants[path] : undefined
  return row ? { id: row.id, public: { name: row.name } } : null
})
