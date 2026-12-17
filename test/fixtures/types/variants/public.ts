import type { TenantDefinition, TenantLookupResult } from '#tenancy'
import { mockTenant } from 'nuxt-tenancy/test-utils/runtime'

declare module '#tenancy' {
  interface TenantPublicData { value: string }
  interface TenantPrivateData { other?: string }
}

const tenant = { id: 'acme', public: { value: 'data' } } satisfies TenantDefinition
tenant satisfies TenantLookupResult
defineNuxtConfig({ tenancy: { tenants: [tenant] } })
// @ts-expect-error required public data
'acme' satisfies TenantDefinition
// @ts-expect-error required public data
'acme' satisfies TenantLookupResult
// @ts-expect-error required public data
defineNuxtConfig({ tenancy: { rootDomains: ['localhost'], wildcardSubdomains: true } })
mockTenant(tenant)
// @ts-expect-error public data is required
mockTenant('acme')
