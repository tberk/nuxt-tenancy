import { createError, matchRouteRules, useRuntimeConfig, useServerHooks } from 'nuxt/server'
import type { RequestEvent, ServerHookable } from 'nuxt/server'
import nitro from '#nuxt-tenancy/nitro'
import { baseURL } from '#nuxt-tenancy/targets'
import { normalizeHost } from '../shared/host'
import type { Protocol } from '../shared/host'
import { isIgnoredPath } from '../shared/paths'
import { isSitemapPath } from '../shared/sitemap'
import type { ResolvedTenancyOptions } from '../shared/types'
import { getOptions } from './options'
import { getAdmission } from './admission'
import { getRequestSiteConfig } from './site-config'
import type { Resolved } from './resolver'

function deny(event: RequestEvent, status: number) {
  nitro.markNoStore(event)
  return new Response('Unavailable', { status, headers: { 'cache-control': 'no-store' } })
}

function safeRuntime(value: unknown) {
  const config = value as { cacheMaxAgeSeconds?: unknown, debug?: unknown } | undefined
  return config?.cacheMaxAgeSeconds === (import.meta.dev ? 0 : false) && config.debug === false
    && Object.keys(config).every(key => key === 'cacheMaxAgeSeconds' || key === 'debug')
}

// Sitemap takes the first forwarded value. Tenancy takes the last trusted
// host. Never let a list or a client-supplied override reach a local fetch.
function check(event: RequestEvent, options: ResolvedTenancyOptions, transport: Protocol, build: BuildConfig) {
  const host = event.req.headers.get('x-forwarded-host')
  const proto = event.req.headers.get('x-forwarded-proto')
  if ((host !== null && (!options.trustForwardedHost || !normalizeHost(host)))
    || (proto !== null && (options.trustForwardedProto ? proto !== 'http' && proto !== 'https' : proto !== transport)))
    return deny(event, 400)

  // XML, registration and indexes read the no-argument runtime config.
  // Don't accept an environment override or a different event-local value.
  const runtime = useRuntimeConfig()
  // The v2 adapter also accepts an event. V3 reads the same config either way.
  const local: (event: RequestEvent) => typeof runtime = useRuntimeConfig
  if (import.meta.prerender || nitro.cacheRule(event) || runtime.app.baseURL !== baseURL
    || build?.version !== '9.4.0' || build.cacheMaxAgeSeconds !== (import.meta.dev ? 0 : false)
    || !safeRuntime(runtime.sitemap) || !safeRuntime(local(event).sitemap))
    return deny(event, 503)

  // A nested v3 request can inherit the parent's source fetch promises.
  delete (event.context as Record<string, unknown>)._sitemapSourceFetches
}

type SourceHooks = ServerHookable<{
  'sitemap:sources': (ctx: { event: RequestEvent, sources: unknown[] }) => void
}>

// Register once after the app's plugins. Check the actual feed selected
// for this request, without banning unrelated cached APIs in the app.
function installSourceCheck(feeds: RegExp[]) {
  const hooks = useServerHooks() as unknown as SourceHooks
  hooks.hook('sitemap:sources', ({ event, sources }) => {
    // Hooks and app middleware have run since admission. Check the host
    // Sitemap will actually forward immediately before it reads the feeds.
    const snapshot = getAdmission(event)
    const headers = event.req.headers
    if (!snapshot || snapshot.authority !== (headers.get('x-forwarded-host') ?? headers.get('host'))) {
      nitro.markNoStore(event)
      throw createError({ status: 503, statusText: 'Sitemap host changed' })
    }
    for (const source of sources) {
      if (source && typeof source === 'object' && 'urls' in source)
        continue
      const path = source && typeof source === 'object' && 'fetch' in source ? source.fetch : source
      if (typeof path === 'string' && feeds.some(pattern => pattern.test(path))) {
        const rule = matchRouteRules(path, 'GET')
        if (!isIgnoredPath(path, getOptions().ignorePaths) && !rule.cache && !rule.redirect && !rule.proxy && !rule.prerender)
          continue
      }
      nitro.markNoStore(event)
      throw createError({ status: 503, statusText: 'Unsafe Sitemap source' })
    }
  })
}

function checkOrigin(event: RequestEvent, { rawHost, tenancy, tenant }: Resolved, scheme: Protocol | null, injected?: string) {
  if (tenancy.overridden || !rawHost || !scheme)
    return deny(event, 404)
  const request = new URL(scheme + '://' + rawHost)
  const site = getRequestSiteConfig(event)
  const canonical = typeof site?.url === 'string' && URL.parse(site.url)
  // Without injection Site Config 5.2.0 defaults to HTTPS in production.
  // A global site URL must not silently replace a tenant's canonical host.
  const expected = injected ?? (import.meta.dev ? request.origin : new URL('https://' + rawHost).origin)
  if (!canonical || (tenant && canonical.href !== expected + '/')
    || (import.meta.dev && event.context.siteConfigNitroOrigin !== request.href))
    return deny(event, 503)
}

interface BuildConfig {
  version?: string
  cacheMaxAgeSeconds?: unknown
}

// The template imports the same build object Sitemap uses for source
// caching. Never read or edit the generated JavaScript.
export default function createGuard(build: BuildConfig, routes: string[]) {
  // The build only admits simple API segments and named parameters.
  const feeds = routes.map(route => new RegExp('^' + route.replace(/:[\w-]+/g, '[\\w-]+') + '$'))
  let installed = false
  return {
    matches: isSitemapPath,
    check(event: RequestEvent, options: ResolvedTenancyOptions, transport: Protocol) {
      if (!installed) {
        installSourceCheck(feeds)
        installed = true
      }
      return check(event, options, transport, build)
    },
    checkOrigin,
  }
}
