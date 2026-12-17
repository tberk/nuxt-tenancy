export const calls: string[] = []

export default defineTenantResolver(({ host }) => {
  calls.push(host)
  return host === 'acme.io' ? 'tenant-1' : null
})
