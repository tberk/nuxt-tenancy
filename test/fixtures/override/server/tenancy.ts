// A stand-in for a database, with a tenant on a custom domain that only this
// resolver knows.
export default defineTenantResolver(async ({ host }) => {
  if (host === 'hooli.test')
    return { id: 'hooli', public: { name: 'Hooli' } }
  return null
})
