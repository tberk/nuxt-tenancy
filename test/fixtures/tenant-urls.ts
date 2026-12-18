export default defineEventHandler((event) => {
  const rootDomain = getQuery(event).root as string
  return ['acme', 'globex'].map(id => getTenantUrl({ id, primary: { subdomain: id } }, { event, rootDomain }))
})
