import { defineEventHandler } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { getOptions } from '../../../../src/runtime/server/options'
import { nested } from './nested'
import { admitted } from './pin'

export function inject(event: RequestEvent) {
  const { tenancy, tenant, authority, scheme } = admitted.get(event.context)!
  if (!getOptions().siteConfig || tenancy.state === 'reserved')
    return

  const origin = new URL(scheme + '://' + authority)
  // The SPA shell can have a different owner by bootstrap. Give it
  // only the same safe origin fallback as the apex.
  if (!tenant || new URL(event.req.url).pathname === '/app/spa') {
    // Match Site Config 5.2.0's nitro:init priority, below configured URLs.
    updateSiteConfig(event, { _context: 'tenancy', _priority: -4, url: origin.origin })
    return
  }

  // Only relative primaries in this directory, under two roots.
  if (!tenancy.overridden && tenancy.rootDomain)
    origin.hostname = tenant.primary.subdomain + '.' + tenancy.rootDomain
  const site = tenant.site
  const url = !tenancy.overridden && site.url ? new URL(site.url).origin : origin.origin
  updateSiteConfig(event, {
    _context: 'tenancy',
    url,
    name: site.name,
    color: site.color,
    ...site.indexable === false && { indexable: false },
  })
}

export default defineEventHandler(event => nested(event, inject))
