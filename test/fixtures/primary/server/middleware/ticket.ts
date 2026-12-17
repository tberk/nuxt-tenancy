import { defineEventHandler } from 'nuxt/server'

// A later app middleware handles tickets, including on the document URL.
export default defineEventHandler((event) => {
  const { pathname, searchParams } = new URL(event.req.url)
  if (event.context.tenant && ['/app/ticket', '/app/catalog'].includes(pathname) && searchParams.has('ticket'))
    return Response.json({ redeemedBy: event.context.tenant.id }, { headers: { 'cache-control': 'no-store' } })
})
