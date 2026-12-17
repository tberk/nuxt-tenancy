import { defineEventHandler, serverFetch } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const value = await event.context.fill(event.req.headers)
  event.res.headers.set('x-fill', value)
  event.res.headers.set('vary', 'Accept')
  event.res.headers.set('etag', '"same"')
  event.res.headers.set('last-modified', 'Mon, 01 Jan 2024 00:00:00 GMT')
  if (new URL(event.req.url).searchParams.has('cookie'))
    event.res.headers.append('set-cookie', `fill=${getTenant(event)!.id}; Path=/app/`)
  if (new URL(event.req.url).searchParams.has('echo')) {
    const echo = await serverFetch(event, '/api/echo', { headers: event.req.headers })
    return { value, sent: await echo.json() }
  }
  return { value }
})
