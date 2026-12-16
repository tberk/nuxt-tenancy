import { getHostPort } from '../shared/host'
import type { Tenancy, Tenant } from '../shared/types'

/** The part of the site config stack of `nuxt-site-config` that is used here. */
interface SiteConfigStack {
  push: (input: Record<string, unknown>) => unknown
  get: (options?: { resolveRefs?: boolean }) => Record<string, unknown>
}

/** What `nuxt-site-config` keeps on the event context. */
interface SiteConfigContext {
  /** Set in Nitro's `request` hook, before any middleware runs. */
  siteConfig?: SiteConfigStack
  /** The request origin as `nuxt-site-config` works it out. */
  siteConfigNitroOrigin?: string
}

interface SiteConfigEvent {
  context: object
  url?: URL
  req: { url: string }
}

/**
 * Replace only the request origin that nuxt-site-config adds in its request
 * hook. At the same priority (SiteConfigPriority.nitro), this later entry
 * wins over that origin but leaves configured URLs and app overrides alone.
 */
export function applyApexSiteConfig(event: SiteConfigEvent, tenancy: Extract<Tenancy, { state: 'apex' }>, rawHost: string | null): void {
  const context: SiteConfigContext = event.context
  if (import.meta.prerender || typeof context.siteConfig?.push !== 'function')
    return

  context.siteConfig.push({
    _context: 'nuxt-tenancy',
    _priority: -4,
    url: getOrigin(event, context, tenancy.overridden?.host ?? tenancy.host, rawHost),
  })
}

/**
 * Apply the tenant to the request's site config, when `nuxt-site-config` is
 * installed: `url` is the origin the tenant was requested on, with the prefix
 * of a tenant in the path, and the tenant's `site` field goes on top.
 *
 * The entry has the default (runtime) priority and is added last, so it wins
 * over `site` in nuxt.config and over `NUXT_SITE_*` variables, which hold the
 * values of the apex. Site config that the app sets later, in its own server
 * middleware or in the app, wins over it.
 */
export function applyTenantSiteConfig(event: SiteConfigEvent, tenant: Readonly<Tenant>, tenancy: Extract<Tenancy, { state: 'tenant' }>, rawHost: string | null): void {
  const context: SiteConfigContext = event.context
  const stack = context.siteConfig
  if (!stack || typeof stack.push !== 'function')
    return

  const { indexable, url, ...site } = tenant.site ?? {}
  const entry: Record<string, unknown> = { _context: 'nuxt-tenancy', ...site }

  // A tenant can take itself out of search engines, but not put itself in:
  // `indexable: true` would also win over the site's own guard, such as
  // `NUXT_SITE_ENV=staging`, and open a preview deployment to crawlers.
  if (String(indexable) === 'false')
    entry.indexable = false

  // An empty `url`, as a row without a custom domain gives, counts as none.
  // The header resolver finds the tenant whatever the host is, so the host is
  // not the tenant's own and the site's URL stays.
  // A tenant in the path is served below its prefix, so the prefix is part of
  // its URL: `https://example.com/acme`.
  // Under the development override, the origin is the one the browser is
  // on, so the tenant's links lead back to the dev server.
  if (url)
    entry.url = url
  else if (tenancy.resolver !== 'header')
    entry.url = getOrigin(event, context, tenancy.overridden?.host ?? tenancy.host, rawHost) + (tenancy.pathPrefix ?? '')

  stack.push(entry)
}

/**
 * The resolved site config of a tenant's request, for the browser to apply on
 * pages that were rendered without the tenant. `undefined` without
 * `nuxt-site-config`.
 */
export function getRequestSiteConfig(event: { context: object }): Record<string, unknown> | undefined {
  const stack = (event.context as SiteConfigContext).siteConfig
  if (!stack || typeof stack.get !== 'function')
    return undefined
  // Keys with an underscore are the stack's own bookkeeping.
  return Object.fromEntries(Object.entries(stack.get({ resolveRefs: true })).filter(([key]) => !key.startsWith('_')))
}

// The ports that a URL leaves out. The protocol is worked out, not read from
// the request, so both count: a proxy that ends TLS may pass `Host` with `:80`.
const DEFAULT_PORTS = new Set(['80', '443'])

function getOrigin(event: SiteConfigEvent, context: SiteConfigContext, host: string, rawHost: string | null): string {
  const port = rawHost ? getHostPort(rawHost) : null
  return `${getProtocol(event, context, host)}//${host}${port && !DEFAULT_PORTS.has(port) ? `:${port}` : ''}`
}

/**
 * The protocol of the tenant's origin, with its colon: the one of the origin
 * that `nuxt-site-config` worked out, which is `https:` in production. It
 * takes only `localhost` itself for a local host, so a tenant on `*.localhost`
 * gets the protocol of the request instead.
 */
function getProtocol(event: SiteConfigEvent, context: SiteConfigContext, host: string): string {
  const isLocal = host === 'localhost' || host.endsWith('.localhost')
  const urls: (URL | string | undefined)[] = [event.url, event.req.url]
  if (!isLocal)
    urls.unshift(context.siteConfigNitroOrigin)
  for (const url of urls) {
    try {
      if (url)
        return new URL(url).protocol
    }
    catch {
      // Try the next one.
    }
  }
  return 'https:'
}
