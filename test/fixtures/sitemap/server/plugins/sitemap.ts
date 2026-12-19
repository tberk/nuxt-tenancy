import { createError, useServerHooks } from 'nuxt/server'
import build from '#sitemap-virtual/static-config.mjs'
import { gate, trace } from '../state'

export default () => {
  // Change the imported build object independently of runtimeConfig.
  if (process.env.TEST_SITEMAP_BUILD_CACHE)
    build.cacheMaxAgeSeconds = 90
  if (process.env.TEST_SITEMAP_BUILD_I18N)
    build.autoI18n = { differentDomains: true, locales: [{ code: 'catalog', domain: 'other.test' }] }

  const hooks = useServerHooks()
  hooks.hook('sitemap:sitemaps-resolved', ({ event }) => {
    trace.push('register:' + requireTenant(event).id)
  })
  hooks.hook('sitemap:sources', async ({ event, sources }) => {
    const id = requireTenant(event).id
    trace.push('sources:' + id)
    event.res.headers.set('x-site', getSiteConfig(event).name)
    const query = new URL(event.req.url).searchParams
    if (query.has('cached') || query.has('headers')) {
      sources.push({ fetch: query.has('cached') ? '/api/cached' : ['/api/feeds/' + id, { headers: { host: 'shop.localhost' } }] })
      return
    }
    if (query.has('pause')) {
      await new Promise<void>((resolve) => {
        gate.release = resolve
      })
    }
    sources.push({ fetch: '/api/feeds/' + id })
  })
  hooks.hook('sitemap:input', ({ event, urls }) => {
    const id = requireTenant(event).id
    if (!urls.length || urls.some(url => url.owner !== id || url.host !== getTenancy(event)!.host)) {
      trace.push('source mismatch')
      event.res.headers.set('cache-control', 'no-store')
      throw createError({ status: 503, message: 'Sitemap source mismatch' })
    }
    event.res.headers.set('x-source-run', String(urls[0].run))
  })
  hooks.hook('sitemap:output', ({ event }) => {
    trace.push('output:' + requireTenant(event).id)
  })
}
