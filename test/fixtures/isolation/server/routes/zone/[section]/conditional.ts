import { defineEventHandler, getRouteRules } from 'nuxt/server'

export default defineEventHandler((event) => {
  const owner = getTenant(event)?.id
  const tag = `"${owner}"`
  const modified = 'Tue, 02 Jan 2024 00:00:00 GMT'
  event.res.headers.set('vary', 'Accept')
  event.res.headers.set('etag', tag)
  event.res.headers.set('last-modified', modified)

  const etag = event.req.headers.get('if-none-match')
  const date = event.req.headers.get('if-modified-since')
  if (etag !== null ? etag === tag : date === modified) {
    event.res.status = 304
    return ''
  }
  return { owner, matched: !!getRouteRules(event).cache, etag, date }
})
