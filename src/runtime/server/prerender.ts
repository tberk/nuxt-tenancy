import { defineEventHandler, matchRouteRules, useRuntimeConfig } from 'nuxt/server'
import nitro from '#nuxt-tenancy/nitro'
import { getScopePath } from '../shared/scope'

// Installed only on Nitro's prerender server. Check discovered links and
// payloads before a renderer (including a generic SPA shell) can answer.
export default defineEventHandler((event) => {
  if (!event.req.headers.has('x-nitro-prerender'))
    return
  const config = useRuntimeConfig()
  const path = nitro.appPath((event.url ?? new URL(event.req.url)).pathname, config.app.baseURL)
  const page = getScopePath(path.replace(/\/+$/, '') || '/')
  const scope = (matchRouteRules(page, 'GET') as { tenancy?: unknown }).tenancy
  const pages = config.tenancyPublicPages as string[]
  if (!pages.includes(page) || (scope !== undefined && scope !== 'any'))
    return new Response('Scoped or unverified page', { status: 403, statusText: 'Scoped or unverified page' })
})
