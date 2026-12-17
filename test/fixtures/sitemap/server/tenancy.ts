import { owners, trace } from './state'

export default defineTenantResolver({
  cache: false,
  resolve({ host }) {
    trace.push('lookup:' + host)
    const id = owners.get(host)
    if (!id)
      return null
    return {
      id,
      primary: { subdomain: id },
      site: { name: id, url: id === 'acme' ? 'https://acme.localhost' : undefined },
    }
  },
})
