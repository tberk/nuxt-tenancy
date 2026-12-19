// The default routes in @nuxtjs/sitemap 9.4.0, including its development
// handlers and the whole named child namespace.
export const sitemapRoutes = ['/sitemap.xml', '/sitemap_index.xml', '/__sitemap__/**']

export function isSitemapPath(path: string) {
  return /^\/(?:sitemap(?:_index)?\.xml\/*$|__sitemap__(?:\/|$))/i.test(path)
}
