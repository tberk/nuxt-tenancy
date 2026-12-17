import { mockTenant } from 'nuxt-tenancy/test-utils/runtime'

mockTenant(null)
mockTenant({ id: 'acme', public: { name: 'Acme' } })
// @ts-expect-error public data is required
mockTenant('acme')
// @ts-expect-error the public name is required
mockTenant({ id: 'acme', public: {} })
// @ts-expect-error private data does not belong in the app
mockTenant({ id: 'acme', public: { name: 'Acme' }, private: { plan: 'pro' } })
