import { defineEventHandler, getRouteRules, useRuntimeConfig } from 'nuxt/server'
import build from '#sitemap-virtual/static-config.mjs'
import { normalizeHost } from '../../../../src/runtime/shared/host'
import { getOptions } from '../../../../src/runtime/server/options'
import { nested } from './nested'
import { inject } from './entry'
import { admitted } from './pin'

function deny(status: number) {
  return new Response('Unavailable', { status, headers: { 'cache-control': 'no-store' } })
}

export default defineEventHandler(async (event) => {
  const path = new URL(event.req.url).pathname
  if (path === '/app/')
    return new Response('Ready')
  if (path === '/app/api/control')
    return
  const headers = event.req.headers
  const host = headers.get('x-forwarded-host')
  const proto = headers.get('x-forwarded-proto')
  const options = getOptions()
  if ((host !== null && (!options.trustForwardedHost || !normalizeHost(host)))
    || (proto !== null && proto !== 'http' && (!options.trustForwardedProto || proto !== 'https')))
    return deny(400)

  // Sitemap reads the imported build object for its source cache, and
  // useRuntimeConfig() without an event for XML, registration and indexes.
  const runtime = useRuntimeConfig().sitemap
  const local = useRuntimeConfig(event).sitemap
  const settings = [build?.cacheMaxAgeSeconds, runtime?.cacheMaxAgeSeconds, local?.cacheMaxAgeSeconds]
  if (path === '/app/api/settings')
    return Response.json(settings)
  const expected = import.meta.dev ? 0 : false
  if (build?.version !== '9.4.0' || build.cacheMaxAgeSeconds !== expected
    || runtime?.cacheMaxAgeSeconds !== expected || local?.cacheMaxAgeSeconds !== expected
    || Object.keys(runtime).some(key => key !== 'cacheMaxAgeSeconds' && key !== 'debug')
    || getRouteRules(event).cache || import.meta.prerender)
    return deny(503)

  const denied = await nested(event, inject)
  if (denied)
    return denied
  const snapshot = admitted.get(event.context)
  if (!snapshot?.tenant || snapshot.tenancy.overridden || snapshot.authority !== (host ?? headers.get('host')))
    return deny(404)

  // This directory has two fixed primary hosts. Off means the app relies
  // on Site Config's request URL. Reject an unrelated configured canonical.
  const site = getSiteConfig(event)
  const request = new URL(snapshot.scheme + '://' + snapshot.authority)
  const canonical = new URL(request)
  if (options.siteConfig) {
    canonical.hostname = snapshot.tenant.id + '.localhost'
    if (snapshot.tenant.id === 'acme')
      canonical.href = 'https://acme.localhost'
  }
  else if (!import.meta.dev) {
    canonical.protocol = 'https:'
  }
  if (!site.url || !URL.canParse(site.url) || new URL(site.url).href !== canonical.href
    || (import.meta.dev && event.context.siteConfigNitroOrigin !== request.href))
    return deny(503)
  event.res.headers.set('x-cache-settings', JSON.stringify(settings))
  event.res.headers.set('x-site', site.name)
})
