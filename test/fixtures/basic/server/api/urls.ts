export default defineEventHandler(async (event) => {
  const root = getQuery(event).root as string | undefined
  return Promise.all(['primary', 'globex', 'alias', 'wrong', 'missing', 'admin', 'solo'].map(id => getTenantUrl(id, event, root)))
})
