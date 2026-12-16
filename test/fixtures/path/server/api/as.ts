export default defineEventHandler(async (event) => {
  if (getQuery(event).invalid) {
    return Promise.all([['bad host', '/'], ['localhost', '//other.test'], ['localhost', 'https://other.test']].map(async ([host, path]) => {
      try {
        await tenantFetchAs(host!, path!)
        return false
      }
      catch (error) {
        return error instanceof TypeError
      }
    }))
  }
  return runWithTenant('acme', async () => {
    const targets = [
      ['globex.localhost:3010', '/api/destination'],
      ['acme.localhost', '/api/destination'],
      ['localhost', '/globex/api/destination'],
      ['localhost', '/api/destination'],
      ['missing.localhost', '/api/destination'],
    ] as const
    return Promise.all(targets.map(async ([host, path]) => {
      const res = await tenantFetchAs(host, path, { protocol: 'https' })
      return res.ok ? res.json() : res.status
    }))
  })
})
