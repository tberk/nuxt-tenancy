import type { TenantDefinition, TenantPrivateData, TenantSiteConfig } from 'nuxt-tenancy'
import type { TenantPublicData } from '#tenancy'

const data: TenantPublicData = { name: 'Acme' }
const billing: TenantPrivateData = { plan: 'pro' }
const site = { name: data.name, url: 'https://acme.test', indexable: false } satisfies TenantSiteConfig
// @ts-expect-error a tenant cannot change the deployment environment
void ({ ...site, env: 'production' } satisfies TenantSiteConfig)
// @ts-expect-error stack priority belongs to the integration
void ({ ...site, _priority: 99 } satisfies TenantSiteConfig)
const tenants = [
  { id: 'acme', public: data, private: billing, site, addresses: [{ domain: 'acme.test' }] },
  { id: 'globex', public: { name: 'Globex' }, private: { plan: 'free' } },
] as const satisfies readonly TenantDefinition[]

export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  compatibilityDate: 'latest',
  // Keep the repository's stub runtime out of the built package's project.
  nitro: { typescript: { tsConfig: { exclude: ['../../../../dist/runtime'] } } },
  tenancy: { rootDomains: ['localhost'], tenants },
})

// Check Nuxt's generated config independently of the exported definitions.
// @ts-expect-error a path cannot select a tenant
defineNuxtConfig({ tenancy: { resolvers: ['path'] } })
// @ts-expect-error a string definition cannot supply required data
defineNuxtConfig({ tenancy: { tenants: ['acme'] } })
// @ts-expect-error required public data is missing
defineNuxtConfig({ tenancy: { tenants: [{ id: 'acme', private: billing }] } })
// @ts-expect-error required private data is missing
defineNuxtConfig({ tenancy: { tenants: [{ id: 'acme', public: data }] } })
// @ts-expect-error missing required field inside public
defineNuxtConfig({ tenancy: { tenants: [{ id: 'acme', public: {}, private: billing }] } })
// @ts-expect-error invalid plan
defineNuxtConfig({ tenancy: { tenants: [{ id: 'acme', public: data, private: { plan: 'trial' } }] } })
// @ts-expect-error wildcard tenants cannot supply required data
defineNuxtConfig({ tenancy: { rootDomains: ['localhost'], wildcardSubdomains: true } })
// @ts-expect-error only a configured ID reference can omit data
'acme' satisfies TenantDefinition
// @ts-expect-error custom fields must go under public or private
void ({ id: 'acme', public: data, private: billing, plan: 'pro' } satisfies TenantDefinition)
// @ts-expect-error an explicit address list cannot be empty
void ({ ...tenants[0], addresses: [] } satisfies TenantDefinition)
// @ts-expect-error one address cannot be both absolute and relative
void ({ ...tenants[0], addresses: [{ domain: 'acme.test', subdomain: 'acme' }] } satisfies TenantDefinition)
const lookup = { ...tenants[1], primary: { domain: 'globex.test' } }
// @ts-expect-error even a previously loaded record cannot supply a lookup primary in config
defineNuxtConfig({ tenancy: { tenants: [lookup] } })

// @ts-expect-error tenant selection uses hosts only
defineNuxtConfig({ tenancy: { tenantHeader: 'x-tenant' } })
// @ts-expect-error aliases are served directly
defineNuxtConfig({ tenancy: { redirectToPrimaryHost: 302 } })
