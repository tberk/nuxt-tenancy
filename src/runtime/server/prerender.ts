import { defineEventHandler, matchRouteRules, useRuntimeConfig } from 'nuxt/server'
import nitro from '#nuxt-tenancy/nitro'
import { isSitemapPath } from '../shared/sitemap'
import { getScopePath, PRERENDER_DENIED } from '../shared/scope'

// Installed only on Nitro's prerender server. Check discovered links and
// payloads before a renderer (including a generic SPA shell) can answer.
export default defineEventHandler((event) => {
  const config = useRuntimeConfig()
  const path = nitro.appPath((event.url ?? new URL(event.req.url)).pathname, config.app.baseURL)
  if (config.tenancySitemap && isSitemapPath(path))
    return new Response(PRERENDER_DENIED, { status: 403, statusText: PRERENDER_DENIED })
  if (!event.req.headers.has('x-nitro-prerender'))
    return
  // Nuxt forwards the original headers when rendering an error. A direct
  // prerender of the error endpoint still has to pass the normal checks.
  if (path === '/__nuxt_error' && nitro.isRenderingError(event))
    return
  const page = getScopePath(path.replace(/\/+$/, '') || '/')
  const scope = (matchRouteRules(page, 'GET') as { tenancy?: unknown }).tenancy
  const pages = config.tenancyPublicPages as string[]
  if (!pages.includes(page) || (scope !== undefined && scope !== 'any'))
    return new Response(PRERENDER_DENIED, { status: 403, statusText: PRERENDER_DENIED })
})
