import { createError, useServerHooks } from 'nuxt/server'
import { gate, trace } from '../state'

export default () => {
  const hooks = useServerHooks()
  hooks.hook('sitemap:sources', async ({ event, sources }) => {
    const id = requireTenant(event).id
    trace.push('sources:' + id)
    if (new URL(event.req.url).searchParams.has('pause')) {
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
