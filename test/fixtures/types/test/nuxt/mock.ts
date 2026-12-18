import { mockTenant } from 'nuxt-tenancy/test-utils/runtime'

mockTenant(null)
mockTenant({ id: 'acme', public: { name: 'Acme' } })
// @ts-expect-error public data is required
mockTenant('acme')
// @ts-expect-error the public name is required
mockTenant({ id: 'acme', public: {} })
// @ts-expect-error private data does not belong in the app
mockTenant({ id: 'acme', public: { name: 'Acme' }, private: { plan: 'pro' } })
// @ts-expect-error a path cannot select a tenant
mockTenant({ id: 'acme', public: { name: 'Acme' } }, { resolver: 'path' })
// @ts-expect-error the mock has no tenant prefix
mockTenant({ id: 'acme', public: { name: 'Acme' } }, { pathPrefix: '/acme' })

mockTenant(null, { state: 'reserved', subdomain: 'admin' })
mockTenant({ id: 'acme', public: { name: 'Acme' } }, { source: 'lookup', host: 'alias.test', isPrimary: false })
// @ts-expect-error a header cannot select a tenant
mockTenant({ id: 'acme', public: { name: 'Acme' } }, { resolver: 'header' })
