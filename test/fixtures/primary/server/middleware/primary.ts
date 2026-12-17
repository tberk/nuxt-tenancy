import { defineEventHandler, sendRedirect } from 'nuxt/server'
import { trace } from '../state'
import { checkpoint, policy } from '../tenancy'
import { getVerifiedPrimaryUrl } from '../verify'

export default defineEventHandler(async (event) => {
  const { method, url } = event.req
  const { pathname, searchParams } = new URL(url)
  if (!policy.enabled || !['GET', 'HEAD'].includes(method)
    || !['/app/catalog', '/app/featured'].includes(pathname) || searchParams.has('ticket'))
    return

  trace.push('verify')
  await checkpoint('policy')
  // Only an explicitly public filter can travel to another origin.
  const path = pathname.slice('/app'.length) + (searchParams.get('sort') === 'new' ? '?sort=new' : '')
  let target
  try {
    target = await getVerifiedPrimaryUrl(event, { path: policy.path ?? path })
  }
  catch {
    return new Response('Verification failed', { status: 503, headers: { 'cache-control': 'no-store' } })
  }
  if (target) {
    event.res.headers.set('cache-control', 'no-store')
    return sendRedirect(event, target, 302)
  }
})
