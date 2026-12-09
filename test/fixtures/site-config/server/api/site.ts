export default defineEventHandler((event) => {
  const { url, name, description, indexable, theme } = getSiteConfig(event)
  return { url, name, description, indexable, theme, fromMiddleware: event.context.siteNameInMiddleware }
})
