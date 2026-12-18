import { defineEventHandler, sendRedirect, useRuntimeConfig } from 'nuxt/server'

// Try a document request to shop.localhost:3000/settings/help. Every other
// route, including APIs, payloads and missing pages, stays on the alias.
export default defineEventHandler(async (event) => {
  const { method, url } = event.req
  const { pathname, searchParams } = new URL(url)
  const base = useRuntimeConfig().app.baseURL.replace(/\/$/, '')
  const path = '/settings/help'
  if (!['GET', 'HEAD'].includes(method) || pathname !== base + path || searchParams.has('ticket'))
    return

  let target
  try {
    target = await getVerifiedPrimaryUrl(event, { path })
  }
  catch {
    return new Response('Verification failed', { status: 503, headers: { 'cache-control': 'no-store' } })
  }
  if (target) {
    event.res.headers.set('cache-control', 'no-store')
    return sendRedirect(event, target, 302)
  }
})
