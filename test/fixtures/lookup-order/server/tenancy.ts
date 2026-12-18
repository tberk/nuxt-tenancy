export const calls: string[] = []
export const shop = { owner: 'acme', gate: Promise.withResolvers<undefined>() }

export default defineTenantResolver(async ({ host }) => {
  calls.push(host)
  if (host === 'shop.localhost') {
    const owner = shop.owner
    if (owner === 'acme')
      await shop.gate.promise
    return owner
  }
  return host === 'acme.io' ? 'tenant-1' : null
})
