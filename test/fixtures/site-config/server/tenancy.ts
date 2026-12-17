// Like a database row with no custom domain: `url` is there, but empty.
export default defineTenantResolver(({ host }) => {
  if (host === 'initech.test')
    return { id: 'initech', public: {}, site: { name: 'Initech', url: undefined } }
  return null
})
