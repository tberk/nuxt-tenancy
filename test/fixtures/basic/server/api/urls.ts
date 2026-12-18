export default defineEventHandler((event) => {
  const { job, root } = getQuery(event)
  if (job)
    return [getTenantUrl('acme'), getTenantUrl('globex'), getTenantUrl({ id: 'outside', primary: { domain: 'other.test' } })]
  return ['primary', 'globex', 'alias', 'wrong', 'missing', 'admin', 'solo'].map(id => getTenantUrl(id, { event, rootDomain: root as string | undefined }))
})
