import { defineEventHandler } from 'nuxt/server'
import { getVerifiedPrimaryUrl } from '../verify'

export default defineEventHandler(async (event) => {
  const { pathname, searchParams } = new URL(event.req.url)
  if (pathname === '/app/api/control')
    return
  const name = getSiteConfig(event).name
  event.res.headers.set('x-site', name)
  if (searchParams.has('refine'))
    updateSiteConfig(event, { name: 'Refined' })
  if (pathname === '/app/move') {
    const target = await getVerifiedPrimaryUrl(event, { path: '/catalog' })
    if (target)
      return new Response(null, { status: 302, headers: { 'location': target, 'cache-control': 'no-store' } })
  }
})
