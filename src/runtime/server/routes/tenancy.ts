import { defineEventHandler } from 'nuxt/server'
import { toPublicTenant } from '../../shared/resolve'
import type { TenancyState } from '../../shared/types'

/**
 * The public tenant of the request. The app calls this when the page carries
 * no tenant: with `ssr: false`, and on prerendered pages.
 */
export default defineEventHandler((event): TenancyState => {
  // The answer depends on the Host header, so no cache may share it.
  event.res.headers.set('cache-control', 'no-store')
  const { tenant, tenancy } = event.context
  return {
    tenant: tenant ? toPublicTenant(tenant) : null,
    tenancy: tenancy ?? null,
  }
})
