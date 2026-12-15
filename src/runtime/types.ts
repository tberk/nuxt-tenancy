/**
 * The public types of nuxt-tenancy. Import them from `#tenancy` in the app and
 * in server code, or from `nuxt-tenancy` elsewhere. Augment `TenantPublicData`
 * and `TenantData` on `#tenancy` to type tenant data:
 *
 * ```ts
 * // shared/types/tenancy.d.ts
 * declare module '#tenancy' {
 *   interface TenantPublicData { name: string }
 *   interface TenantData { plan: 'free' | 'pro' }
 * }
 * ```
 */

export type {
  ModuleOptions,
  PublicTenant,
  Tenancy,
  TenancyCacheOptions,
  TenancyScope,
  Tenant,
  TenantData,
  TenantDefinition,
  TenantPublicData,
  TenantResolverName,
  TenantSiteConfig,
  UnknownHostMode,
} from './shared/types'
export type { HostMatch } from './shared/resolve'
export type { PrimaryHostRedirectStatus, TenancyOverridden, TenancyResolvedContext, TenancyState, TenancyUnknownContext } from './shared/types'
export type { TenantCacheStats, TenantCacheStore, TenantCacheTarget, TenantLookupResult, TenantResolverCacheOptions, TenantResolverDefinition } from './server/lookup'
export type { TenantCachedFunctionOptions, TenantStorage, TenantStorageValue } from './server/types'
