// The app's own server middleware already sees the tenant's site config, and
// can change it.
export default defineEventHandler((event) => {
  event.context.siteNameInMiddleware = getSiteConfig(event).name
  if (getQuery(event).override)
    updateSiteConfig(event, { name: 'Overridden' })
})
