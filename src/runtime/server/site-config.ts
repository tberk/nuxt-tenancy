import type { RequestEvent } from 'nuxt/server'
import api from '#nuxt-tenancy/site-config'
import { primaryHost } from '../shared/directory'
import { hostOrigin, parseAuthority } from '../shared/host'
import type { Protocol } from '../shared/host'
import { destinationOrigin } from './origin'
import type { Resolved } from './resolver'

export interface SiteConfigApi {
  getNitroOrigin: () => string
  updateSiteConfig: (event: RequestEvent, input: Record<string, unknown>) => void
  getSiteConfig: (event: RequestEvent, options: { resolveRefs: true }) => Record<string, unknown>
}

// SEO metadata never participates in admission or destination verification.
function seoOrigin(value: unknown) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value))
    return
  const url = URL.parse(value)
  if (url && !url.username && !url.password)
    return url.origin
}

export function applySiteConfig(event: RequestEvent, { rawHost, tenancy, tenant }: Resolved, scheme: Protocol, roots: string[], shell: boolean) {
  if (!api || !rawHost || tenancy.state === 'unknown')
    return
  const request = parseAuthority(rawHost)
  const origin = request && hostOrigin(request.host, scheme, request.port)
  if (!origin)
    return
  // Site Config 5.2.0 can use the dev listener for preview links, even
  // when the admitted request is localhost on a different port. Only
  // replace its default, preserving explicit overrides and hook changes.
  if (import.meta.dev && !process.env.NUXT_SITE_HOST_OVERRIDE && !process.env.NUXT_SITE_PORT_OVERRIDE) {
    const current = event.context.siteConfigNitroOrigin
    if (current !== origin + '/' && current === api.getNitroOrigin())
      event.context.siteConfigNitroOrigin = origin + '/'
  }
  if (shell || !tenant) {
    // Match Site Config 5.2.0's nitro:init entry. A configured URL still
    // wins. A generic shell must survive a change of owner before bootstrap.
    api.updateSiteConfig(event, { _context: 'nuxt-tenancy', _priority: -4, url: origin })
    return
  }

  const site = tenant.site
  const primary = tenant.primary && primaryHost(tenant.primary, roots, tenancy.rootDomain ?? null)
  const url = import.meta.dev && tenancy.overridden
    ? origin
    : seoOrigin(site?.url)
      ?? (primary && destinationOrigin(primary, roots, { authority: rawHost, scheme })) ?? origin

  // Only public metadata. Never pass stack controls, environment settings
  // or an indexing opt-in through from a database row.
  const entry: Record<string, unknown> = { _context: 'nuxt-tenancy', url }
  for (const key of ['name', 'description', 'defaultLocale', 'color', 'theme'] as const) {
    if (typeof site?.[key] === 'string')
      entry[key] = site[key]
  }
  if (typeof site?.trailingSlash === 'boolean')
    entry.trailingSlash = site.trailingSlash
  if (site?.indexable === false)
    entry.indexable = false
  api.updateSiteConfig(event, entry)
  return url
}

/** Mirror the resolved public values sent by Site Config during SSR. */
export function getRequestSiteConfig(event: RequestEvent): Record<string, unknown> | undefined {
  if (!api)
    return
  const site = api.getSiteConfig(event, { resolveRefs: true })
  return Object.fromEntries(Object.entries(site).filter(([key]) => !key.startsWith('_')))
}
