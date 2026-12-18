import { defineEventHandler } from 'nuxt/server'
import { toPublicTenant } from '../../shared/resolve'
import type { TenancyResponse } from '../../shared/types'
import { getOptions } from '../options'
import { getRequestSiteConfig } from '../site-config'

/**
 * The public tenant of the request. The app calls this when the page carries
 * no tenant: with `ssr: false`, and on prerendered pages.
 */
export default defineEventHandler((event): TenancyResponse => {
  // The answer depends on the Host header, so no cache may share it.
  event.res.headers.set('cache-control', 'no-store')
  const { tenant, tenancy } = event.context
  if (!tenancy)
    throw new Error('[nuxt-tenancy] Missing bootstrap admission.')
  return {
    tenant: tenant ? toPublicTenant(tenant) : null,
    tenancy,
    // The page was rendered without the tenant, so its site config is the one
    // of the build. Left out of JSON without a tenant or `nuxt-site-config`.
    site: tenant && getOptions().siteConfig ? getRequestSiteConfig(event) : undefined,
  }
})
