import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler((event) => {
  const { name, url, description, env, color } = getSiteConfig(event)
  const result = {
    tenant: getTenant(event)?.id ?? null,
    name, url, description, env, color,
    indexable: getSiteIndexable(event),
    initial: event.context.initial,
    hook: event.context.atHook,
    canonical: withSiteUrl(event, '/catalog', { withBase: true }),
    based: createSitePathResolver(event, { absolute: true, withBase: true })('/app/catalog'),
  }
  updateSiteConfig(event, { name: 'Child write' })
  return result
})
