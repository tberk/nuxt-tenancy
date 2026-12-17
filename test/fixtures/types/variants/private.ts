import type { TenantDefinition, TenantLookupResult } from '#tenancy'
import { mockTenant } from 'nuxt-tenancy/test-utils/runtime'

declare module '#tenancy' {
  interface TenantPrivateData { value: string }
  interface TenantPublicData { other?: string }
}

const tenant = { id: 'acme', private: { value: 'data' } } satisfies TenantDefinition
tenant satisfies TenantLookupResult
defineNuxtConfig({ tenancy: { tenants: [tenant] } })
// @ts-expect-error required private data
'acme' satisfies TenantDefinition
// @ts-expect-error required private data
'acme' satisfies TenantLookupResult
// @ts-expect-error required private data
defineNuxtConfig({ tenancy: { rootDomains: ['localhost'], wildcardSubdomains: true } })
mockTenant('acme')
mockTenant({ id: 'acme' })
