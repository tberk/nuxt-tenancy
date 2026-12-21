import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler((event) => {
  const { name, url, description, env, color } = getSiteConfig(event)
  const tenant = getTenant(event)
  const result = {
    tenant: tenant?.id ?? null,
    name, url, description, env, color,
    link: tenant && getTenantUrl(tenant, { event, path: '/catalog' }),
    indexable: getSiteIndexable(event),
    initial: event.context.initial,
    hook: event.context.atHook,
    preview: withSiteUrl(event, '/catalog', { canonical: false, withBase: true }),
    canonical: withSiteUrl(event, '/catalog', { withBase: true }),
    based: createSitePathResolver(event, { absolute: true, withBase: true })('/app/catalog'),
  }
  updateSiteConfig(event, { name: 'Child write' })
  return result
})
