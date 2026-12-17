// Every tenant of the `tenants` option, as server code gets them, the part
// that may reach a browser, and whether the list can be changed.
export default defineEventHandler(() => {
  const tenants = getTenants()
  // A write to a frozen object throws in a module, which is strict code.
  const throws = (write: () => void) => {
    try {
      write()
      return false
    }
    catch {
      return true
    }
  }
  const frozen = throws(() => {
    (tenants as unknown as { id: string }[])[0]!.id = 'changed'
  }) && throws(() => {
    (tenants as unknown as unknown[]).push({ id: 'added', public: {} })
  })
  return {
    tenants,
    jobs: tenants?.map(({ id }) => runWithTenant(id, () => requireTenant().private)),
    loaded: runWithTenant({ id: 'other', private: { secret: 'loaded' } }, () => requireTenant()),
    public: tenants?.map(tenant => ({ id: tenant.id, public: tenant.public })) ?? null,
    frozen,
  }
})
