export default defineEventHandler(event => [
  getTenantUrl({ id: 'other', primary: { domain: 'BROKEN.TEST.' } }, { event }),
  getTenantUrl({ id: 'other', primary: { subdomain: 'brand' } }, { event }),
  getTenantUrl({ id: 'other', primary: { domain: 'acme.localhost' } }, { event }),
  getTenantUrl({ id: 'other', primary: { subdomain: 'admin' } }, { event }),
  getTenantUrl({ id: 'other', primary: { subdomain: 'www' } }, { event }),
  getTenantUrl({ id: 'other', primary: { subdomain: 'eu' } }, { event }),
  getTenantUrl({ id: 'other', primary: { domain: '127.1' } }, { event }),
  getTenantUrl({ id: 'Fixed', primary: { domain: 'broken.test' } }, { event }),
  getTenantUrl('umbrella', { event }),
])
