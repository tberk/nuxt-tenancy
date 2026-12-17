export default defineTenantResolver(({ host }) => host === 'shop.localhost' ? 'app' : null)
