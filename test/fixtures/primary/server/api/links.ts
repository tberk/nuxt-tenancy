import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler((event) => {
  // A later consumer must use the origin admitted before application code.
  event.req.headers.set('x-forwarded-host', 'other.example.test:9999')
  event.req.headers.set('x-forwarded-proto', 'http')
  return {
    local: getTenantUrl(requireTenant(event), { event, path: '/catalog?sort=new#offers' }),
    exact: getTenantUrl('south', { event, rootDomain: 'localhost' }),
    explicit: getTenantUrl('north', { event, rootDomain: 'EXAMPLE.TEST.' }),
    invalid: getTenantUrl('north', { event, path: '/%2e./escape' }),
    ambiguous: getTenantUrl('north'),
    job: getTenantUrl('north', { rootDomain: 'localhost', path: '/reports' }),
  }
})
