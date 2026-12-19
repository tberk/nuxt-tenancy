import type { ModuleOptions, Tenant, TenantDefinition, TenantLookupResult } from 'nuxt-tenancy'
import type { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { mockTenant } from 'nuxt-tenancy/test-utils/runtime'

declare module '#tenancy' {
  interface TenantPublicData { name?: string }
  interface TenantPrivateData { plan?: 'free' | 'pro' }
}

const tenants = ['acme', { id: 'globex' }, { id: 'other', private: { plan: 'free' } }] as const satisfies readonly TenantDefinition[]
defineNuxtConfig({ tenancy: { tenants } })
const rootDomains = ['localhost'] as const
void ({ rootDomains, wildcardSubdomains: true } satisfies ModuleOptions)
defineNuxtConfig({ tenancy: { rootDomains, wildcardSubdomains: true } })
// @ts-expect-error wildcard mode needs at least one root
void ({ rootDomains: [], wildcardSubdomains: true } satisfies ModuleOptions)
// @ts-expect-error wildcard mode and lists cannot be combined
defineNuxtConfig({ tenancy: { rootDomains: ['localhost'], wildcardSubdomains: true, tenants } })
'acme' satisfies TenantLookupResult
mockTenant('acme')
mockTenant({ id: 'acme' })
declare const tenant: Tenant
tenant.public.name?.toUpperCase()
tenant.private.plan?.toUpperCase()
// @ts-expect-error optional data still has a type
void ({ id: 'acme', private: { plan: 'trial' } } satisfies TenantDefinition)

declare const response: Awaited<ReturnType<typeof fetchWithHost>>
response.bytes satisfies Buffer
response.body satisfies string
