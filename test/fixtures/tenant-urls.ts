export default defineEventHandler((event) => {
  const root = getQuery(event).root as string
  return Promise.all(['acme', 'globex'].map(id => getTenantUrl(id, event, root)))
})
