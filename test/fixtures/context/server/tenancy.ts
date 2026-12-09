import { calls, rows } from './db'

export default defineTenantResolver(async (host, _event, { subdomain }) => {
  const key = subdomain ?? host
  calls[key] = (calls[key] ?? 0) + 1
  await new Promise(resolve => setTimeout(resolve, 20))
  return rows[key] ?? null
})
