import { defineTenantResolver } from '#imports'

export default defineTenantResolver(({ host }) => host === 'shop.localhost' ? 'layer' : 'layer-only')
